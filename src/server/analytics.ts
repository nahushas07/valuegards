import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  bills,
  budgets,
  emiInstallments,
  emiPayments,
  expenses,
  financialReminders,
  income,
  loans,
  notifications,
  savingsContributions,
  savingsGoals,
  subscriptions,
  users,
} from '../db/schema.ts';
import {
  addDaysISO,
  addMonthsISO,
  annualEquivalent,
  daysBetweenISO,
  formatCurrency,
  fromMinor,
  getCurrentMonthKey,
  getTodayISO,
  monthlyEquivalent,
  sumMoney,
  toDecimalString,
  toMinor,
} from '../lib/finance.ts';

export async function syncUserAlertsAndReminders(userId: number) {
  const today = getTodayISO();
  const in14Days = addDaysISO(today, 14);
  const currentMonth = getCurrentMonthKey();

  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow) return;

  const currency = userRow.currency || 'INR';

  // Mark overdue installments & bills dynamically without altering paid records
  const pendingInsts = await db
    .select()
    .from(emiInstallments)
    .where(and(eq(emiInstallments.userId, userId), eq(emiInstallments.status, 'pending')));

  for (const inst of pendingInsts) {
    if (inst.dueDate < today) {
      await db
        .update(emiInstallments)
        .set({ status: 'overdue', updatedAt: new Date() })
        .where(eq(emiInstallments.id, inst.id));
    }
  }

  const upcomingBills = await db
    .select()
    .from(bills)
    .where(and(eq(bills.userId, userId), eq(bills.status, 'upcoming')));

  for (const b of upcomingBills) {
    if (b.dueDate < today) {
      await db
        .update(bills)
        .set({ status: 'overdue', updatedAt: new Date() })
        .where(eq(bills.id, b.id));
    }
  }

  const [userLoans, userInsts, userSubs, userBills, userBudgets, userExpenses, userGoals] =
    await Promise.all([
      db.select().from(loans).where(eq(loans.userId, userId)),
      db.select().from(emiInstallments).where(eq(emiInstallments.userId, userId)),
      db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
      db.select().from(bills).where(eq(bills.userId, userId)),
      db.select().from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.month, currentMonth))),
      db.select().from(expenses).where(eq(expenses.userId, userId)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
    ]);

  const loanMap = new Map(userLoans.map((l) => [l.id, l]));
  const notifInserts: Array<typeof notifications.$inferInsert> = [];
  const reminderInserts: Array<typeof financialReminders.$inferInsert> = [];

  // EMI notifications & deduplicated reminders
  for (const inst of userInsts) {
    if (inst.status === 'paid') continue;
    const loan = loanMap.get(inst.loanId);
    if (!loan || loan.status !== 'active') continue;

    if (inst.dueDate <= in14Days) {
      const remKey = `emi:${inst.id}:${inst.dueDate}`;
      reminderInserts.push({
        userId,
        title: `${loan.loanName} — EMI #${inst.installmentNumber}`,
        sourceType: 'emi',
        sourceId: inst.id,
        amount: inst.emiAmount,
        dueDate: inst.dueDate,
        status: inst.dueDate < today ? 'overdue' : 'upcoming',
        notes: `${loan.lenderName}`,
        dedupeKey: remKey,
      });

      if (userRow.notifyEmi) {
        if (inst.dueDate < today) {
          notifInserts.push({
            userId,
            type: 'overdue_emi',
            title: `Overdue EMI: ${loan.loanName}`,
            message: `Installment #${inst.installmentNumber} of ${formatCurrency(inst.emiAmount, currency)} was due on ${inst.dueDate}.`,
            dedupeKey: `notif:overdue_emi:${inst.id}`,
          });
        } else {
          notifInserts.push({
            userId,
            type: 'upcoming_emi',
            title: `Upcoming EMI: ${loan.loanName}`,
            message: `Installment #${inst.installmentNumber} of ${formatCurrency(inst.emiAmount, currency)} is due on ${inst.dueDate}.`,
            dedupeKey: `notif:upcoming_emi:${inst.id}`,
          });
        }
      }
    }
  }

  // Subscription renewal notifications & reminders
  for (const sub of userSubs) {
    if (sub.status !== 'active') continue;
    if (sub.renewalDate >= today && sub.renewalDate <= in14Days) {
      reminderInserts.push({
        userId,
        title: `${sub.name} Renewal`,
        sourceType: 'subscription',
        sourceId: sub.id,
        amount: sub.amount,
        dueDate: sub.renewalDate,
        status: 'upcoming',
        notes: `${sub.provider} (${sub.billingCycle})`,
        dedupeKey: `sub:${sub.id}:${sub.renewalDate}`,
      });

      if (userRow.notifySubscriptions) {
        notifInserts.push({
          userId,
          type: 'subscription_renewal',
          title: `Subscription renewing: ${sub.name}`,
          message: `${formatCurrency(sub.amount, currency)} (${sub.billingCycle}) renews on ${sub.renewalDate}.`,
          dedupeKey: `notif:sub:${sub.id}:${sub.renewalDate}`,
        });
      }
    }
  }

  // Bill reminders & notifications
  for (const b of userBills) {
    if (b.status === 'paid') continue;
    if (b.dueDate <= in14Days) {
      reminderInserts.push({
        userId,
        title: b.title,
        sourceType: 'bill',
        sourceId: b.id,
        amount: b.amount,
        dueDate: b.dueDate,
        status: b.dueDate < today ? 'overdue' : 'upcoming',
        notes: b.category,
        dedupeKey: `bill:${b.id}:${b.dueDate}`,
      });

      if (userRow.notifyBills) {
        notifInserts.push({
          userId,
          type: 'bill_due',
          title: b.dueDate < today ? `Overdue bill: ${b.title}` : `Bill due soon: ${b.title}`,
          message: `${formatCurrency(b.amount, currency)} for ${b.category} is due on ${b.dueDate}.`,
          dedupeKey: `notif:bill:${b.id}:${b.dueDate}:${b.dueDate < today ? 'overdue' : 'due'}`,
        });
      }
    }
  }

  // Budget warnings
  if (userRow.notifyBudgets && userBudgets.length > 0) {
    const monthExpenses = userExpenses.filter((e) => e.date.startsWith(currentMonth));
    for (const bud of userBudgets) {
      const spent = sumMoney(
        monthExpenses
          .filter((e) => bud.category === 'All' || e.category === bud.category)
          .map((e) => e.amount)
      );
      const limit = fromMinor(toMinor(bud.limitAmount));
      if (limit > 0) {
        const pct = Math.round((spent / limit) * 100);
        if (pct >= 100) {
          notifInserts.push({
            userId,
            type: 'budget_warning',
            title: `Budget exceeded: ${bud.name}`,
            message: `Spent ${formatCurrency(spent, currency)} of ${formatCurrency(limit, currency)} (${pct}%) for ${currentMonth}.`,
            dedupeKey: `notif:budget:exceeded:${bud.id}:${currentMonth}`,
          });
        } else if (pct >= bud.alertThreshold) {
          notifInserts.push({
            userId,
            type: 'budget_warning',
            title: `Approaching budget: ${bud.name}`,
            message: `You have utilized ${pct}% (${formatCurrency(spent, currency)} of ${formatCurrency(limit, currency)}) this month.`,
            dedupeKey: `notif:budget:warn:${bud.id}:${currentMonth}`,
          });
        }
      }
    }
  }

  // Goal milestone notifications (50%, 75%, 100%)
  if (userRow.notifyGoals) {
    for (const g of userGoals) {
      const target = fromMinor(toMinor(g.targetAmount));
      const curr = fromMinor(toMinor(g.currentAmount));
      if (target <= 0) continue;
      const pct = Math.floor((curr / target) * 100);
      const milestone = pct >= 100 ? 100 : pct >= 75 ? 75 : pct >= 50 ? 50 : 0;
      if (milestone > 0) {
        notifInserts.push({
          userId,
          type: 'goal_milestone',
          title: `${g.name} reached ${milestone}%`,
          message: `Saved ${formatCurrency(curr, currency)} toward your ${formatCurrency(target, currency)} goal.`,
          dedupeKey: `notif:goal:${g.id}:m${milestone}`,
        });
      }
    }
  }

  if (reminderInserts.length > 0) {
    await db.insert(financialReminders).values(reminderInserts).onConflictDoNothing();
  }
  if (notifInserts.length > 0) {
    await db.insert(notifications).values(notifInserts).onConflictDoNothing();
  }
}

export async function buildFinancialOverview(userId: number, currency: string = 'INR') {
  const today = getTodayISO();
  const currentMonth = today.slice(0, 7);
  const prevMonth = addMonthsISO(today, -1, 1).slice(0, 7);
  const in30Days = addDaysISO(today, 30);

  const [
    allIncome,
    allExpenses,
    allBudgets,
    allSubs,
    allLoans,
    allInstallments,
    allEmiPayments,
    allBills,
    allGoals,
    allContributions,
    allReminders,
    unreadNotifs,
  ] = await Promise.all([
    db.select().from(income).where(eq(income.userId, userId)).orderBy(desc(income.dateReceived)),
    db.select().from(expenses).where(eq(expenses.userId, userId)).orderBy(desc(expenses.date)),
    db.select().from(budgets).where(eq(budgets.userId, userId)),
    db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
    db.select().from(loans).where(eq(loans.userId, userId)),
    db.select().from(emiInstallments).where(eq(emiInstallments.userId, userId)),
    db.select().from(emiPayments).where(eq(emiPayments.userId, userId)),
    db.select().from(bills).where(eq(bills.userId, userId)),
    db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
    db.select().from(savingsContributions).where(eq(savingsContributions.userId, userId)),
    db.select().from(financialReminders).where(eq(financialReminders.userId, userId)),
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false))),
  ]);

  // Core monthly and total figures
  const monthIncomeRows = allIncome.filter((r) => r.dateReceived.startsWith(currentMonth));
  const prevMonthIncomeRows = allIncome.filter((r) => r.dateReceived.startsWith(prevMonth));
  const monthExpenseRows = allExpenses.filter((r) => r.date.startsWith(currentMonth));
  const prevMonthExpenseRows = allExpenses.filter((r) => r.date.startsWith(prevMonth));

  const monthlyIncome = sumMoney(monthIncomeRows.map((r) => r.amount));
  const prevMonthlyIncome = sumMoney(prevMonthIncomeRows.map((r) => r.amount));
  const monthlyExpenses = sumMoney(monthExpenseRows.map((r) => r.amount));
  const prevMonthlyExpenses = sumMoney(prevMonthExpenseRows.map((r) => r.amount));

  const totalIncomeAll = sumMoney(allIncome.map((r) => r.amount));
  const totalExpensesAll = sumMoney(allExpenses.map((r) => r.amount));
  const totalEmiPaidAll = sumMoney(allEmiPayments.map((r) => r.amount));
  const availableBalance = fromMinor(
    toMinor(totalIncomeAll) - toMinor(totalExpensesAll) - toMinor(totalEmiPaidAll)
  );

  const totalSavings = sumMoney(allGoals.map((g) => g.currentAmount));

  const activeLoans = allLoans.filter((l) => l.status === 'active');
  const monthlyEmiCommitments = sumMoney(activeLoans.map((l) => l.emiAmount));
  const outstandingLoanBalance = sumMoney(activeLoans.map((l) => l.outstandingPrincipal));

  const activeSubs = allSubs.filter((s) => s.status === 'active');
  const monthlySubscriptionCommitments = sumMoney(
    activeSubs.map((s) => monthlyEquivalent(s.amount, s.billingCycle))
  );
  const annualSubscriptionCommitments = sumMoney(
    activeSubs.map((s) => annualEquivalent(s.amount, s.billingCycle))
  );

  // Unified upcoming payments (next 30 days + overdue)
  const loanMap = new Map(allLoans.map((l) => [l.id, l]));
  type UpcomingItem = {
    id: string;
    sourceId: number;
    sourceType: 'emi' | 'subscription' | 'bill' | 'custom';
    title: string;
    category: string;
    amount: number;
    dueDate: string;
    status: 'upcoming' | 'overdue' | 'paid';
  };

  const upcomingPayments: UpcomingItem[] = [];

  for (const inst of allInstallments) {
    if (inst.status === 'paid') continue;
    const loan = loanMap.get(inst.loanId);
    if (!loan || loan.status !== 'active') continue;
    if (inst.dueDate <= in30Days) {
      upcomingPayments.push({
        id: `emi-${inst.id}`,
        sourceId: inst.id,
        sourceType: 'emi',
        title: `${loan.loanName} (EMI #${inst.installmentNumber})`,
        category: `${loan.loanType} Loan`,
        amount: fromMinor(toMinor(inst.emiAmount)),
        dueDate: inst.dueDate,
        status: inst.dueDate < today ? 'overdue' : 'upcoming',
      });
    }
  }

  for (const sub of activeSubs) {
    if (sub.renewalDate <= in30Days) {
      upcomingPayments.push({
        id: `sub-${sub.id}`,
        sourceId: sub.id,
        sourceType: 'subscription',
        title: `${sub.name} Renewal`,
        category: sub.category,
        amount: fromMinor(toMinor(sub.amount)),
        dueDate: sub.renewalDate,
        status: sub.renewalDate < today ? 'overdue' : 'upcoming',
      });
    }
  }

  for (const b of allBills) {
    if (b.status === 'paid') continue;
    if (b.dueDate <= in30Days) {
      upcomingPayments.push({
        id: `bill-${b.id}`,
        sourceId: b.id,
        sourceType: 'bill',
        title: b.title,
        category: b.category,
        amount: fromMinor(toMinor(b.amount)),
        dueDate: b.dueDate,
        status: b.dueDate < today ? 'overdue' : 'upcoming',
      });
    }
  }

  for (const rem of allReminders) {
    if (rem.sourceType !== 'custom' || rem.status === 'completed') continue;
    if (rem.dueDate <= in30Days) {
      upcomingPayments.push({
        id: `rem-${rem.id}`,
        sourceId: rem.id,
        sourceType: 'custom',
        title: rem.title,
        category: 'Custom Reminder',
        amount: fromMinor(toMinor(rem.amount)),
        dueDate: rem.dueDate,
        status: rem.dueDate < today ? 'overdue' : 'upcoming',
      });
    }
  }

  upcomingPayments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const upcomingPaymentsTotal = sumMoney(upcomingPayments.map((u) => u.amount));

  // 6-month series for charts
  const monthKeys: string[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    monthKeys.push(addMonthsISO(today, -offset, 1).slice(0, 7));
  }

  const monthlySeries = monthKeys.map((mk) => {
    const inc = sumMoney(
      allIncome.filter((r) => r.dateReceived.startsWith(mk)).map((r) => r.amount)
    );
    const exp = sumMoney(allExpenses.filter((r) => r.date.startsWith(mk)).map((r) => r.amount));
    const emiPaid = sumMoney(
      allEmiPayments.filter((p) => p.paidDate.startsWith(mk)).map((p) => p.amount)
    );
    const savedContrib = sumMoney(
      allContributions.filter((c) => c.contributionDate.startsWith(mk)).map((c) => c.amount)
    );
    const netSavings = fromMinor(toMinor(inc) - toMinor(exp) - toMinor(emiPaid));
    const [yy, mm] = mk.split('-').map(Number);
    const label = new Date(Date.UTC(yy, mm - 1, 1)).toLocaleDateString('en-IN', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    });
    return {
      month: mk,
      label,
      income: inc,
      expenses: exp,
      emiPaid,
      savingsContributions: savedContrib,
      netCashflow: netSavings,
    };
  });

  // Expense category distribution for current month (fallback to all-time if current month empty)
  const catSource = monthExpenseRows.length > 0 ? monthExpenseRows : allExpenses;
  const categoryTotalsMap = new Map<string, number>();
  for (const row of catSource) {
    const prev = categoryTotalsMap.get(row.category) || 0;
    categoryTotalsMap.set(row.category, prev + toMinor(row.amount));
  }
  const expenseByCategory = Array.from(categoryTotalsMap.entries())
    .map(([category, minor]) => ({ category, amount: fromMinor(minor) }))
    .sort((a, b) => b.amount - a.amount);

  // Loan repayment progress
  const loanProgress = allLoans.map((l) => {
    const principal = fromMinor(toMinor(l.principalAmount));
    const outstanding = fromMinor(toMinor(l.outstandingPrincipal));
    const paidPrincipal = Math.max(0, fromMinor(toMinor(principal) - toMinor(outstanding)));
    const completionPct = principal > 0 ? Math.min(100, Math.round((paidPrincipal / principal) * 100)) : 0;
    return {
      id: l.id,
      loanName: l.loanName,
      lenderName: l.lenderName,
      loanType: l.loanType,
      principal,
      outstanding,
      paidPrincipal,
      emiAmount: fromMinor(toMinor(l.emiAmount)),
      completionPct,
      status: l.status,
    };
  });

  // Recent unified transactions (income + expenses)
  const recentTransactions = [
    ...allIncome.map((i) => ({
      id: `inc-${i.id}`,
      rawId: i.id,
      type: 'income' as const,
      title: i.title,
      category: i.category,
      date: i.dateReceived,
      amount: fromMinor(toMinor(i.amount)),
      paymentMethod: i.paymentMethod,
      notes: i.description,
    })),
    ...allExpenses.map((e) => ({
      id: `exp-${e.id}`,
      rawId: e.id,
      type: 'expense' as const,
      title: e.title,
      category: e.category,
      date: e.date,
      amount: fromMinor(toMinor(e.amount)),
      paymentMethod: e.paymentMethod,
      notes: e.notes,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 10);

  // Budget status for current month
  const currentBudgets = allBudgets.filter((b) => b.month === currentMonth);
  const budgetStatuses = currentBudgets.map((b) => {
    const spent = sumMoney(
      monthExpenseRows
        .filter((e) => b.category === 'All' || e.category === b.category)
        .map((e) => e.amount)
    );
    const limit = fromMinor(toMinor(b.limitAmount));
    const remaining = fromMinor(toMinor(limit) - toMinor(spent));
    const utilization = limit > 0 ? Math.round((spent / limit) * 100) : 0;
    return {
      ...b,
      limitAmountNum: limit,
      spent,
      remaining,
      utilization,
      state:
        utilization >= 100
          ? 'exceeded'
          : utilization >= b.alertThreshold
            ? 'warning'
            : 'healthy',
    };
  });

  // Rule-based Smart Financial Insights (100% dynamic from DB)
  const insights: Array<{
    id: string;
    severity: 'info' | 'positive' | 'warning' | 'alert';
    title: string;
    detail: string;
    metric?: string;
  }> = [];

  // 1. Category MoM comparison
  const prevCatMap = new Map<string, number>();
  for (const e of prevMonthExpenseRows) {
    prevCatMap.set(e.category, (prevCatMap.get(e.category) || 0) + toMinor(e.amount));
  }
  const currCatMap = new Map<string, number>();
  for (const e of monthExpenseRows) {
    currCatMap.set(e.category, (currCatMap.get(e.category) || 0) + toMinor(e.amount));
  }

  let biggestIncrease: { category: string; pct: number; delta: number } | null = null;
  for (const [cat, currMinor] of currCatMap.entries()) {
    const prevMinor = prevCatMap.get(cat) || 0;
    if (prevMinor > 0 && currMinor > prevMinor) {
      const pct = Math.round(((currMinor - prevMinor) / prevMinor) * 100);
      if (!biggestIncrease || pct > biggestIncrease.pct) {
        biggestIncrease = { category: cat, pct, delta: fromMinor(currMinor - prevMinor) };
      }
    }
  }
  if (biggestIncrease && biggestIncrease.pct >= 8) {
    insights.push({
      id: 'cat-increase',
      severity: 'warning',
      title: `${biggestIncrease.category} spending rose ${biggestIncrease.pct}%`,
      detail: `Your ${biggestIncrease.category.toLowerCase()} expenses increased by ${formatCurrency(biggestIncrease.delta, currency)} compared with last month.`,
      metric: `+${biggestIncrease.pct}%`,
    });
  }

  // 2. Subscriptions insight
  if (monthlySubscriptionCommitments > 0) {
    insights.push({
      id: 'subs-total',
      severity: 'info',
      title: `Subscriptions total ${formatCurrency(monthlySubscriptionCommitments, currency)}/month`,
      detail: `Across ${activeSubs.length} active recurring service${activeSubs.length === 1 ? '' : 's'}, your annualized subscription cost is ${formatCurrency(annualSubscriptionCommitments, currency)}.`,
      metric: `${activeSubs.length} active`,
    });
  }

  // 3. Upcoming payments insight
  if (upcomingPayments.length > 0) {
    const overdueCount = upcomingPayments.filter((u) => u.status === 'overdue').length;
    insights.push({
      id: 'upcoming-commitments',
      severity: overdueCount > 0 ? 'alert' : 'info',
      title: `${upcomingPayments.length} upcoming financial commitment${upcomingPayments.length === 1 ? '' : 's'}`,
      detail: `You have ${formatCurrency(upcomingPaymentsTotal, currency)} scheduled across the next 30 days${overdueCount > 0 ? ` (${overdueCount} overdue)` : ''}.`,
      metric: formatCurrency(upcomingPaymentsTotal, currency),
    });
  }

  // 4. Budget alerts insight
  const exceededBudgets = budgetStatuses.filter((b) => b.state === 'exceeded');
  const warningBudgets = budgetStatuses.filter((b) => b.state === 'warning');
  if (exceededBudgets.length > 0) {
    const top = exceededBudgets[0];
    insights.push({
      id: 'budget-exceeded',
      severity: 'alert',
      title: `${top.name} exceeded by ${formatCurrency(Math.abs(top.remaining), currency)}`,
      detail: `Utilization has reached ${top.utilization}% of your ${formatCurrency(top.limitAmountNum, currency)} allocation.`,
      metric: `${top.utilization}%`,
    });
  } else if (warningBudgets.length > 0) {
    const top = warningBudgets[0];
    insights.push({
      id: 'budget-approaching',
      severity: 'warning',
      title: `Approaching ${top.name} limit`,
      detail: `You have used ${top.utilization}% with ${formatCurrency(top.remaining, currency)} remaining this month.`,
      metric: `${top.utilization}%`,
    });
  }

  // 5. Savings rate MoM comparison
  const currSavingsRate =
    monthlyIncome > 0
      ? Math.round(((monthlyIncome - monthlyExpenses - monthlyEmiCommitments) / monthlyIncome) * 100)
      : 0;
  const prevSavingsRate =
    prevMonthlyIncome > 0
      ? Math.round(
          ((prevMonthlyIncome - prevMonthlyExpenses - monthlyEmiCommitments) / prevMonthlyIncome) * 100
        )
      : 0;
  if (monthlyIncome > 0 && prevMonthlyIncome > 0) {
    const diff = currSavingsRate - prevSavingsRate;
    insights.push({
      id: 'savings-rate',
      severity: diff >= 0 ? 'positive' : 'warning',
      title:
        diff >= 0
          ? `Savings rate improved to ${currSavingsRate}%`
          : `Savings rate dipped to ${currSavingsRate}%`,
      detail:
        diff >= 0
          ? `Your net monthly retention improved by ${diff} percentage points compared with last month.`
          : `Your net monthly retention is ${Math.abs(diff)} percentage points lower than last month.`,
      metric: `${currSavingsRate}%`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: 'empty-insight',
      severity: 'info',
      title: 'Record income and expenses to unlock insights',
      detail: 'Dynamic comparisons, budget alerts, and spending trend observations appear automatically as you record transactions.',
    });
  }

  // Educational Financial Health Score (0-100)
  const computeScoreForMonth = (
    inc: number,
    exp: number,
    emi: number,
    budgetRatioAvg: number,
    obligationsCoveredRatio: number,
    consistencyScore: number
  ) => {
    // 1. Savings Rate (25 pts): >= 30% -> 25 pts
    const netRate = inc > 0 ? Math.max(0, (inc - exp - emi) / inc) : 0;
    const savingsScore = inc > 0 ? Math.min(25, Math.round((netRate / 0.3) * 25)) : 0;

    // 2. Budget Adherence (20 pts)
    const budgetScore = Math.max(0, Math.min(20, Math.round(budgetRatioAvg * 20)));

    // 3. Debt-to-Income (20 pts): EMI <= 20% -> 20 pts, >= 55% -> 0 pts
    let debtScore = 20;
    if (inc > 0) {
      const dti = emi / inc;
      if (dti <= 0.2) debtScore = 20;
      else if (dti >= 0.55) debtScore = 0;
      else debtScore = Math.round(((0.55 - dti) / 0.35) * 20);
    } else if (emi > 0) {
      debtScore = 5;
    }

    // 4. Upcoming Obligations Coverage (15 pts)
    const obligationsScore = Math.max(0, Math.min(15, Math.round(obligationsCoveredRatio * 15)));

    // 5. Spending Consistency (20 pts)
    const consistencyPts = Math.max(0, Math.min(20, Math.round(consistencyScore)));

    const total = savingsScore + budgetScore + debtScore + obligationsScore + consistencyPts;
    return {
      total,
      savingsScore,
      budgetScore,
      debtScore,
      obligationsScore,
      consistencyPts,
    };
  };

  // Current budget adherence ratio
  const currentBudgetAdherence =
    budgetStatuses.length > 0
      ? budgetStatuses.reduce((acc, b) => acc + (b.utilization <= 100 ? 1 : Math.max(0, 1 - (b.utilization - 100) / 50)), 0) /
        budgetStatuses.length
      : monthlyIncome > 0
        ? 0.75
        : 0;

  // Obligations coverage ratio (available balance vs upcoming 30-day obligations)
  const obligationsCoverage =
    upcomingPaymentsTotal <= 0
      ? 1
      : availableBalance <= 0
        ? 0.2
        : Math.min(1, availableBalance / (upcomingPaymentsTotal * 1.5));

  // Spending consistency across recent months (lower variance -> higher score)
  const nonZeroExpenses = monthlySeries.map((m) => m.expenses).filter((v) => v > 0);
  let consistencyPts = 15;
  if (nonZeroExpenses.length >= 2) {
    const mean = nonZeroExpenses.reduce((a, b) => a + b, 0) / nonZeroExpenses.length;
    const variance =
      nonZeroExpenses.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / nonZeroExpenses.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
    consistencyPts = Math.max(4, Math.min(20, Math.round((1 - Math.min(cv, 0.8)) * 20)));
  } else if (nonZeroExpenses.length === 0) {
    consistencyPts = 0;
  }

  const currentHealth = computeScoreForMonth(
    monthlyIncome,
    monthlyExpenses,
    monthlyEmiCommitments,
    currentBudgetAdherence,
    obligationsCoverage,
    consistencyPts
  );

  const healthHistory = monthlySeries.map((m) => {
    const histScore = computeScoreForMonth(
      m.income,
      m.expenses,
      m.emiPaid || monthlyEmiCommitments,
      currentBudgetAdherence,
      obligationsCoverage,
      consistencyPts
    );
    return {
      month: m.month,
      label: m.label,
      score: m.income === 0 && m.expenses === 0 ? 0 : histScore.total,
    };
  });

  const healthRecommendations: string[] = [];
  if (currentHealth.savingsScore < 18) {
    healthRecommendations.push(
      'Aim to retain at least 25–30% of monthly income after expenses and EMI obligations.'
    );
  }
  if (currentHealth.budgetScore < 16) {
    healthRecommendations.push(
      'Review categories exceeding their monthly budget limits and rebalance allocations before month-end.'
    );
  }
  if (currentHealth.debtScore < 15) {
    healthRecommendations.push(
      'Monthly loan EMIs represent an elevated share of income; consider simulating an extra repayment to reduce tenure.'
    );
  }
  if (currentHealth.obligationsScore < 12) {
    healthRecommendations.push(
      'Maintain a cash buffer of at least 1.5× your upcoming 30-day bills and EMI obligations.'
    );
  }
  if (healthRecommendations.length === 0) {
    healthRecommendations.push(
      'Your cashflow balance, debt load, and budget discipline are in strong standing. Continue automated goal contributions.'
    );
  }

  // Subscription Leak Detector (explicit user usage data only)
  const categoryCountMap = new Map<string, number>();
  for (const s of activeSubs) {
    categoryCountMap.set(s.category, (categoryCountMap.get(s.category) || 0) + 1);
  }

  const subscriptionLeakAnalysis = activeSubs.map((s) => {
    const daysSinceLastUsed = s.lastUsedDate ? daysBetweenISO(s.lastUsedDate, today) : null;
    const annualCost = annualEquivalent(s.amount, s.billingCycle);
    const monthlyCost = monthlyEquivalent(s.amount, s.billingCycle);
    const similarCategoryCount = categoryCountMap.get(s.category) || 1;
    const reasons: string[] = [];

    if (daysSinceLastUsed === null) {
      reasons.push('No usage date recorded yet — log your last-used date to evaluate activity.');
    } else if (daysSinceLastUsed >= 30) {
      reasons.push(`Recorded as last used ${daysSinceLastUsed} days ago.`);
    }
    if (similarCategoryCount > 1) {
      reasons.push(`${similarCategoryCount} active subscriptions in ${s.category}.`);
    }

    const flagLevel: 'review' | 'unverified' | 'overlap' | 'healthy' =
      daysSinceLastUsed !== null && daysSinceLastUsed >= 30
        ? 'review'
        : daysSinceLastUsed === null
          ? 'unverified'
          : similarCategoryCount > 1
            ? 'overlap'
            : 'healthy';

    return {
      id: s.id,
      name: s.name,
      provider: s.provider,
      category: s.category,
      billingCycle: s.billingCycle,
      amount: fromMinor(toMinor(s.amount)),
      monthlyCost,
      annualCost,
      lastUsedDate: s.lastUsedDate,
      daysSinceLastUsed,
      similarCategoryCount,
      flagLevel,
      reasons,
    };
  });

  return {
    summary: {
      monthlyIncome,
      prevMonthlyIncome,
      monthlyExpenses,
      prevMonthlyExpenses,
      availableBalance,
      totalSavings,
      monthlyEmiCommitments,
      monthlySubscriptionCommitments,
      annualSubscriptionCommitments,
      outstandingLoanBalance,
      upcomingPaymentsTotal,
      upcomingPaymentsCount: upcomingPayments.length,
      unreadNotificationsCount: unreadNotifs.length,
    },
    charts: {
      monthlySeries,
      expenseByCategory,
      loanProgress,
    },
    recentTransactions,
    upcomingPayments,
    budgetStatuses,
    insights,
    financialHealth: {
      score: currentHealth.total,
      breakdown: [
        {
          key: 'savings',
          label: 'Savings Rate',
          score: currentHealth.savingsScore,
          maxScore: 25,
          explanation: 'Proportion of monthly income retained after expenses and EMI payments.',
        },
        {
          key: 'budgets',
          label: 'Budget Adherence',
          score: currentHealth.budgetScore,
          maxScore: 20,
          explanation: 'How consistently current-month spending stays within defined category budgets.',
        },
        {
          key: 'debt',
          label: 'Debt Load Relative to Income',
          score: currentHealth.debtScore,
          maxScore: 20,
          explanation: 'Ratio of monthly EMI commitments to monthly income (lower ratio scores higher).',
        },
        {
          key: 'obligations',
          label: 'Upcoming Obligations Coverage',
          score: currentHealth.obligationsScore,
          maxScore: 15,
          explanation: 'Available balance coverage against bills, renewals, and EMIs due within 30 days.',
        },
        {
          key: 'consistency',
          label: 'Spending Consistency',
          score: currentHealth.consistencyPts,
          maxScore: 20,
          explanation: 'Stability of month-to-month expenditure volatility over the past 6 months.',
        },
      ],
      history: healthHistory,
      recommendations: healthRecommendations,
      disclaimer:
        'Educational self-assessment derived exclusively from your recorded VALUEGUARDS data. This is not an official credit bureau score.',
    },
    subscriptionLeakAnalysis,
  };
}
