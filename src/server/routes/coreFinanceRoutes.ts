import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  budgets,
  categories,
  emiPayments,
  expenses,
  income,
  savingsContributions,
  savingsGoals,
  subscriptions,
} from '../../db/schema.ts';
import { type AuthRequest, requireAuth } from '../auth.ts';
import { buildFinancialOverview, syncUserAlertsAndReminders } from '../analytics.ts';
import { generateFinancialSummaryExplanation } from '../gemini.ts';
import {
  addDaysISO,
  annualEquivalent,
  daysBetweenISO,
  fromMinor,
  getCurrentMonthKey,
  getTodayISO,
  monthlyEquivalent,
  sumMoney,
  toDecimalString,
  toMinor,
} from '../../lib/finance.ts';

export const coreFinanceRouter = Router();
coreFinanceRouter.use(requireAuth);

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const monthRegex = /^\d{4}-\d{2}$/;

const incomeSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  category: z.string().trim().min(1, 'Category is required').max(60),
  dateReceived: z.string().regex(isoDateRegex, 'Date must be YYYY-MM-DD'),
  paymentMethod: z.string().trim().min(1).max(60).default('Bank Transfer'),
  description: z.string().trim().max(400).optional().default(''),
});

const expenseSchema = z.object({
  title: z.string().trim().min(1, 'Expense title is required').max(120),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  category: z.string().trim().min(1, 'Category is required').max(60),
  date: z.string().regex(isoDateRegex, 'Date must be YYYY-MM-DD'),
  paymentMethod: z.string().trim().min(1).max(60).default('UPI'),
  notes: z.string().trim().max(400).optional().default(''),
});

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(50),
  type: z.enum(['income', 'expense']),
});

const budgetSchema = z.object({
  name: z.string().trim().min(1, 'Budget name is required').max(100),
  category: z.string().trim().min(1).max(60),
  period: z.enum(['weekly', 'monthly']).default('monthly'),
  limitAmount: z.coerce.number().positive('Budget limit must be greater than zero'),
  month: z.string().regex(monthRegex, 'Month must be YYYY-MM').default(getCurrentMonthKey()),
  alertThreshold: z.coerce.number().int().min(50).max(100).default(80),
});

// Overview & Dashboard
coreFinanceRouter.get('/overview', async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    await syncUserAlertsAndReminders(user.id);
    const data = await buildFinancialOverview(user.id, user.currency);
    return res.json(data);
  } catch (error) {
    console.error('Overview error:', error);
    return res.status(500).json({ error: 'Failed to calculate financial overview' });
  }
});

// Optional AI Financial Summary Explanation
coreFinanceRouter.post('/insights/ai-explain', async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const question = typeof req.body?.question === 'string' ? req.body.question.slice(0, 280) : undefined;
    const overview = await buildFinancialOverview(user.id, user.currency);

    const sanitizedSummary = {
      currency: user.currency,
      monthlyIncome: overview.summary.monthlyIncome,
      monthlyExpenses: overview.summary.monthlyExpenses,
      availableBalance: overview.summary.availableBalance,
      totalSavings: overview.summary.totalSavings,
      monthlyEmiCommitments: overview.summary.monthlyEmiCommitments,
      monthlySubscriptionCommitments: overview.summary.monthlySubscriptionCommitments,
      outstandingLoanBalance: overview.summary.outstandingLoanBalance,
      upcomingPaymentsTotal: overview.summary.upcomingPaymentsTotal,
      financialHealthScore: overview.financialHealth.score,
      topExpenseCategories: overview.charts.expenseByCategory.slice(0, 6),
      exceededBudgets: overview.budgetStatuses
        .filter((b) => b.utilization >= 80)
        .map((b) => ({ name: b.name, utilization: b.utilization })),
      ruleBasedInsights: overview.insights.map((i) => `${i.title}: ${i.detail}`),
    };

    const result = await generateFinancialSummaryExplanation(sanitizedSummary, question);
    return res.json(result);
  } catch (error: any) {
    console.error('AI explanation error:', error);
    return res.status(503).json({
      error: error?.message || 'AI explanation service is currently unavailable. All core analytics remain active.',
    });
  }
});

// Categories
coreFinanceRouter.get('/categories', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(categories)
      .where(eq(categories.userId, req.dbUser!.id));
    return res.json({ categories: rows });
  } catch (error) {
    console.error('Categories list error:', error);
    return res.status(500).json({ error: 'Failed to load categories' });
  }
});

coreFinanceRouter.post('/categories', async (req: AuthRequest, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category' });
  }
  try {
    const [created] = await db
      .insert(categories)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        type: parsed.data.type,
        isCustom: true,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      return res.status(409).json({ error: 'Category already exists' });
    }
    return res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create category error:', error);
    return res.status(500).json({ error: 'Failed to create custom category' });
  }
});

coreFinanceRouter.delete('/categories/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid category ID' });
  try {
    await db
      .delete(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, req.dbUser!.id), eq(categories.isCustom, true)));
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete category error:', error);
    return res.status(500).json({ error: 'Failed to delete category' });
  }
});

// Income CRUD
coreFinanceRouter.get('/income', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(income)
      .where(eq(income.userId, req.dbUser!.id))
      .orderBy(desc(income.dateReceived), desc(income.id));

    const currentMonth = getCurrentMonthKey();
    const currentYear = currentMonth.slice(0, 4);
    const monthlyTotal = sumMoney(
      rows.filter((r) => r.dateReceived.startsWith(currentMonth)).map((r) => r.amount)
    );
    const annualTotal = sumMoney(
      rows.filter((r) => r.dateReceived.startsWith(currentYear)).map((r) => r.amount)
    );

    return res.json({
      records: rows.map((r) => ({ ...r, amountNum: fromMinor(toMinor(r.amount)) })),
      monthlyTotal,
      annualTotal,
    });
  } catch (error) {
    console.error('Income list error:', error);
    return res.status(500).json({ error: 'Failed to load income records' });
  }
});

coreFinanceRouter.post('/income', async (req: AuthRequest, res) => {
  const parsed = incomeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid income record' });
  }
  try {
    const [created] = await db
      .insert(income)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        amount: toDecimalString(parsed.data.amount),
        category: parsed.data.category,
        dateReceived: parsed.data.dateReceived,
        paymentMethod: parsed.data.paymentMethod,
        description: parsed.data.description,
      })
      .returning();
    return res.status(201).json({ record: created });
  } catch (error) {
    console.error('Create income error:', error);
    return res.status(500).json({ error: 'Failed to save income record' });
  }
});

coreFinanceRouter.put('/income/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = incomeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid income data' });
  }
  try {
    const [updated] = await db
      .update(income)
      .set({
        title: parsed.data.title,
        amount: toDecimalString(parsed.data.amount),
        category: parsed.data.category,
        dateReceived: parsed.data.dateReceived,
        paymentMethod: parsed.data.paymentMethod,
        description: parsed.data.description,
        updatedAt: new Date(),
      })
      .where(and(eq(income.id, id), eq(income.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Income record not found' });
    return res.json({ record: updated });
  } catch (error) {
    console.error('Update income error:', error);
    return res.status(500).json({ error: 'Failed to update income record' });
  }
});

coreFinanceRouter.delete('/income/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(income)
      .where(and(eq(income.id, id), eq(income.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Income record not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete income error:', error);
    return res.status(500).json({ error: 'Failed to delete income record' });
  }
});

// Expenses CRUD
coreFinanceRouter.get('/expenses', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(expenses)
      .where(eq(expenses.userId, req.dbUser!.id))
      .orderBy(desc(expenses.date), desc(expenses.id));

    const currentMonth = getCurrentMonthKey();
    const monthlyTotal = sumMoney(
      rows.filter((r) => r.date.startsWith(currentMonth)).map((r) => r.amount)
    );
    const totalAll = sumMoney(rows.map((r) => r.amount));

    return res.json({
      records: rows.map((r) => ({ ...r, amountNum: fromMinor(toMinor(r.amount)) })),
      monthlyTotal,
      totalAll,
    });
  } catch (error) {
    console.error('Expenses list error:', error);
    return res.status(500).json({ error: 'Failed to load expense records' });
  }
});

coreFinanceRouter.post('/expenses', async (req: AuthRequest, res) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense data' });
  }
  try {
    const [created] = await db
      .insert(expenses)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        amount: toDecimalString(parsed.data.amount),
        category: parsed.data.category,
        date: parsed.data.date,
        paymentMethod: parsed.data.paymentMethod,
        notes: parsed.data.notes,
      })
      .returning();

    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json({ record: created });
  } catch (error) {
    console.error('Create expense error:', error);
    return res.status(500).json({ error: 'Failed to save expense' });
  }
});

coreFinanceRouter.put('/expenses/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense data' });
  }
  try {
    const [updated] = await db
      .update(expenses)
      .set({
        title: parsed.data.title,
        amount: toDecimalString(parsed.data.amount),
        category: parsed.data.category,
        date: parsed.data.date,
        paymentMethod: parsed.data.paymentMethod,
        notes: parsed.data.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(expenses.id, id), eq(expenses.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Expense not found' });
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.json({ record: updated });
  } catch (error) {
    console.error('Update expense error:', error);
    return res.status(500).json({ error: 'Failed to update expense' });
  }
});

coreFinanceRouter.delete('/expenses/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(expenses)
      .where(and(eq(expenses.id, id), eq(expenses.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Expense not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete expense error:', error);
    return res.status(500).json({ error: 'Failed to delete expense' });
  }
});

// Budgets CRUD with dynamic spending & month comparison
coreFinanceRouter.get('/budgets', async (req: AuthRequest, res) => {
  try {
    const monthParam =
      typeof req.query.month === 'string' && monthRegex.test(req.query.month)
        ? req.query.month
        : getCurrentMonthKey();

    const today = getTodayISO();
    const weekStart = addDaysISO(today, -6);

    const [allBudgets, allExpenses] = await Promise.all([
      db.select().from(budgets).where(eq(budgets.userId, req.dbUser!.id)),
      db.select().from(expenses).where(eq(expenses.userId, req.dbUser!.id)),
    ]);

    const filtered = allBudgets.filter((b) => b.month === monthParam);

    const enriched = filtered.map((b) => {
      const relevantExpenses = allExpenses.filter((e) => {
        const catMatch = b.category === 'All' || e.category === b.category;
        if (!catMatch) return false;
        if (b.period === 'weekly') {
          return e.date >= weekStart && e.date <= today;
        }
        return e.date.startsWith(b.month);
      });

      const spent = sumMoney(relevantExpenses.map((e) => e.amount));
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

    // Monthly budget vs actual comparison across all months that have budgets or expenses
    const monthTotalsMap = new Map<string, { budgeted: number; spent: number }>();
    for (const b of allBudgets) {
      const cur = monthTotalsMap.get(b.month) || { budgeted: 0, spent: 0 };
      cur.budgeted = fromMinor(toMinor(cur.budgeted) + toMinor(b.limitAmount));
      monthTotalsMap.set(b.month, cur);
    }
    for (const e of allExpenses) {
      const mk = e.date.slice(0, 7);
      if (monthTotalsMap.has(mk)) {
        const cur = monthTotalsMap.get(mk)!;
        cur.spent = fromMinor(toMinor(cur.spent) + toMinor(e.amount));
      }
    }
    const comparison = Array.from(monthTotalsMap.entries())
      .map(([month, v]) => ({ month, ...v }))
      .sort((a, b) => a.month.localeCompare(b.month));

    return res.json({
      month: monthParam,
      budgets: enriched,
      comparison,
    });
  } catch (error) {
    console.error('Budgets list error:', error);
    return res.status(500).json({ error: 'Failed to load budgets' });
  }
});

coreFinanceRouter.post('/budgets', async (req: AuthRequest, res) => {
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid budget' });
  }
  try {
    const [created] = await db
      .insert(budgets)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        category: parsed.data.category,
        period: parsed.data.period,
        limitAmount: toDecimalString(parsed.data.limitAmount),
        month: parsed.data.month,
        alertThreshold: parsed.data.alertThreshold,
      })
      .returning();
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json({ budget: created });
  } catch (error) {
    console.error('Create budget error:', error);
    return res.status(500).json({ error: 'Failed to create budget' });
  }
});

coreFinanceRouter.put('/budgets/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid budget' });
  }
  try {
    const [updated] = await db
      .update(budgets)
      .set({
        name: parsed.data.name,
        category: parsed.data.category,
        period: parsed.data.period,
        limitAmount: toDecimalString(parsed.data.limitAmount),
        month: parsed.data.month,
        alertThreshold: parsed.data.alertThreshold,
        updatedAt: new Date(),
      })
      .where(and(eq(budgets.id, id), eq(budgets.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Budget not found' });
    return res.json({ budget: updated });
  } catch (error) {
    console.error('Update budget error:', error);
    return res.status(500).json({ error: 'Failed to update budget' });
  }
});

coreFinanceRouter.delete('/budgets/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(budgets)
      .where(and(eq(budgets.id, id), eq(budgets.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Budget not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete budget error:', error);
    return res.status(500).json({ error: 'Failed to delete budget' });
  }
});

// Unified Filtered Reports endpoint (used by Analytics & Reports + PDF/CSV export)
coreFinanceRouter.get('/reports', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const today = getTodayISO();
    const defaultStart = `${today.slice(0, 7)}-01`;
    const startDate =
      typeof req.query.startDate === 'string' && isoDateRegex.test(req.query.startDate)
        ? req.query.startDate
        : defaultStart;
    const endDate =
      typeof req.query.endDate === 'string' && isoDateRegex.test(req.query.endDate)
        ? req.query.endDate
        : today;
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category : 'All';
    const reportType = typeof req.query.reportType === 'string' ? req.query.reportType : 'summary';

    const spanDays = Math.max(1, daysBetweenISO(startDate, endDate) + 1);
    const prevEnd = addDaysISO(startDate, -1);
    const prevStart = addDaysISO(prevEnd, -(spanDays - 1));

    const [allIncome, allExpenses, allBudgets, allSubs, allEmiPayments, allGoals, allContribs] =
      await Promise.all([
        db.select().from(income).where(eq(income.userId, userId)).orderBy(desc(income.dateReceived)),
        db.select().from(expenses).where(eq(expenses.userId, userId)).orderBy(desc(expenses.date)),
        db.select().from(budgets).where(eq(budgets.userId, userId)),
        db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
        db.select().from(emiPayments).where(eq(emiPayments.userId, userId)),
        db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
        db.select().from(savingsContributions).where(eq(savingsContributions.userId, userId)),
      ]);

    const inRange = (d: string) => d >= startDate && d <= endDate;
    const inPrevRange = (d: string) => d >= prevStart && d <= prevEnd;

    const filteredIncome = allIncome.filter(
      (i) => inRange(i.dateReceived) && (categoryFilter === 'All' || i.category === categoryFilter)
    );
    const filteredExpenses = allExpenses.filter(
      (e) => inRange(e.date) && (categoryFilter === 'All' || e.category === categoryFilter)
    );
    const filteredEmiPayments = allEmiPayments.filter((p) => inRange(p.paidDate));
    const filteredContribs = allContribs.filter((c) => inRange(c.contributionDate));

    const prevIncome = allIncome.filter(
      (i) => inPrevRange(i.dateReceived) && (categoryFilter === 'All' || i.category === categoryFilter)
    );
    const prevExpenses = allExpenses.filter(
      (e) => inPrevRange(e.date) && (categoryFilter === 'All' || e.category === categoryFilter)
    );

    const totalIncome = sumMoney(filteredIncome.map((i) => i.amount));
    const totalExpenses = sumMoney(filteredExpenses.map((e) => e.amount));
    const totalEmiPaid = sumMoney(filteredEmiPayments.map((p) => p.amount));
    const totalSavingsAdded = sumMoney(filteredContribs.map((c) => c.amount));
    const netCashflow = fromMinor(toMinor(totalIncome) - toMinor(totalExpenses) - toMinor(totalEmiPaid));

    const prevTotalIncome = sumMoney(prevIncome.map((i) => i.amount));
    const prevTotalExpenses = sumMoney(prevExpenses.map((e) => e.amount));

    // Category breakdown
    const catMap = new Map<string, number>();
    for (const e of filteredExpenses) {
      catMap.set(e.category, (catMap.get(e.category) || 0) + toMinor(e.amount));
    }
    const categoryBreakdown = Array.from(catMap.entries())
      .map(([category, minor]) => ({
        category,
        amount: fromMinor(minor),
        sharePct: totalExpenses > 0 ? Math.round((fromMinor(minor) / totalExpenses) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const activeSubs = allSubs.filter((s) => s.status === 'active');
    const subscriptionSummary = activeSubs.map((s) => ({
      id: s.id,
      name: s.name,
      provider: s.provider,
      category: s.category,
      billingCycle: s.billingCycle,
      amount: fromMinor(toMinor(s.amount)),
      monthlyCost: monthlyEquivalent(s.amount, s.billingCycle),
      annualCost: annualEquivalent(s.amount, s.billingCycle),
      renewalDate: s.renewalDate,
    }));

    const startMonth = startDate.slice(0, 7);
    const endMonth = endDate.slice(0, 7);
    const rangeBudgets = allBudgets
      .filter((b) => b.month >= startMonth && b.month <= endMonth)
      .map((b) => {
        const spent = sumMoney(
          allExpenses
            .filter((e) => e.date.startsWith(b.month) && (b.category === 'All' || e.category === b.category))
            .map((e) => e.amount)
        );
        const limit = fromMinor(toMinor(b.limitAmount));
        return {
          id: b.id,
          name: b.name,
          category: b.category,
          month: b.month,
          limit,
          spent,
          remaining: fromMinor(toMinor(limit) - toMinor(spent)),
          utilization: limit > 0 ? Math.round((spent / limit) * 100) : 0,
        };
      });

    const savingsProgress = allGoals.map((g) => {
      const target = fromMinor(toMinor(g.targetAmount));
      const current = fromMinor(toMinor(g.currentAmount));
      return {
        id: g.id,
        name: g.name,
        target,
        current,
        remaining: Math.max(0, fromMinor(toMinor(target) - toMinor(current))),
        progressPct: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0,
        targetDate: g.targetDate,
      };
    });

    const rows = [
      ...filteredIncome.map((i) => ({
        date: i.dateReceived,
        type: 'Income',
        title: i.title,
        category: i.category,
        paymentMethod: i.paymentMethod,
        amount: fromMinor(toMinor(i.amount)),
        notes: i.description,
      })),
      ...filteredExpenses.map((e) => ({
        date: e.date,
        type: 'Expense',
        title: e.title,
        category: e.category,
        paymentMethod: e.paymentMethod,
        amount: fromMinor(toMinor(e.amount)),
        notes: e.notes,
      })),
      ...filteredEmiPayments.map((p) => ({
        date: p.paidDate,
        type: p.paymentType === 'prepayment' ? 'Loan Prepayment' : 'Loan EMI',
        title: p.notes || 'Loan repayment',
        category: 'Loan & EMI',
        paymentMethod: p.paymentMethod,
        amount: fromMinor(toMinor(p.amount)),
        notes: p.notes,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    return res.json({
      filters: { startDate, endDate, category: categoryFilter, reportType, prevStart, prevEnd },
      totals: {
        totalIncome,
        totalExpenses,
        totalEmiPaid,
        totalSavingsAdded,
        netCashflow,
        prevTotalIncome,
        prevTotalExpenses,
      },
      categoryBreakdown,
      subscriptionSummary,
      rangeBudgets,
      savingsProgress,
      rows,
    });
  } catch (error) {
    console.error('Reports error:', error);
    return res.status(500).json({ error: 'Failed to generate financial report' });
  }
});
