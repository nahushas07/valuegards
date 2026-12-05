import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  bills,
  emiInstallments,
  emiPayments,
  expenses,
  financialReminders,
  loans,
  notifications,
  savingsContributions,
  savingsGoals,
  subscriptionPayments,
  subscriptions,
} from '../../db/schema.ts';
import { type AuthRequest, requireAuth } from '../auth.ts';
import { syncUserAlertsAndReminders } from '../analytics.ts';
import {
  addMonthsISO,
  annualEquivalent,
  calculateReducingBalanceEmi,
  fromMinor,
  generateRepaymentSchedule,
  getTodayISO,
  monthlyEquivalent,
  nextBillingDate,
  sumMoney,
  toDecimalString,
  toMinor,
} from '../../lib/finance.ts';

export const commitmentsRouter = Router();
commitmentsRouter.use(requireAuth);

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const subscriptionSchema = z.object({
  name: z.string().trim().min(1, 'Subscription name is required').max(120),
  provider: z.string().trim().min(1, 'Provider is required').max(100),
  category: z.string().trim().min(1).max(60).default('Streaming'),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  billingCycle: z.enum(['weekly', 'monthly', 'quarterly', 'half-yearly', 'yearly']),
  startDate: z.string().regex(isoDateRegex),
  renewalDate: z.string().regex(isoDateRegex),
  paymentMethod: z.string().trim().min(1).max(60).default('Credit Card'),
  status: z.enum(['active', 'paused', 'cancelled']).default('active'),
  lastUsedDate: z.string().regex(isoDateRegex).nullable().optional(),
  notes: z.string().trim().max(400).optional().default(''),
});

const loanSchema = z.object({
  loanName: z.string().trim().min(1, 'Loan name is required').max(120),
  lenderName: z.string().trim().min(1, 'Lender name is required').max(100),
  loanType: z.enum(['Personal', 'Home', 'Education', 'Vehicle', 'Gold', 'Other']).default('Personal'),
  principalAmount: z.coerce.number().positive('Principal must be positive'),
  annualInterestRate: z.coerce.number().min(0).max(60),
  startDate: z.string().regex(isoDateRegex),
  tenureMonths: z.coerce.number().int().min(1).max(480),
  emiDueDay: z.coerce.number().int().min(1).max(28).default(5),
});

const billSchema = z.object({
  title: z.string().trim().min(1, 'Bill title is required').max(120),
  category: z.string().trim().min(1).max(60).default('Electricity'),
  amount: z.coerce.number().positive('Amount must be positive'),
  dueDate: z.string().regex(isoDateRegex),
  isRecurring: z.boolean().default(true),
  recurrence: z.enum(['monthly', 'quarterly', 'yearly', 'one-time']).default('monthly'),
  status: z.enum(['upcoming', 'paid', 'overdue']).default('upcoming'),
  paymentMethod: z.string().trim().min(1).max(60).default('UPI'),
  notes: z.string().trim().max(400).optional().default(''),
});

const reminderSchema = z.object({
  title: z.string().trim().min(1, 'Reminder title is required').max(120),
  amount: z.coerce.number().min(0).default(0),
  dueDate: z.string().regex(isoDateRegex),
  notes: z.string().trim().max(400).optional().default(''),
});

const goalSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required').max(120),
  targetAmount: z.coerce.number().positive('Target amount must be greater than zero'),
  currentAmount: z.coerce.number().min(0).default(0),
  targetDate: z.string().regex(isoDateRegex),
  description: z.string().trim().max(400).optional().default(''),
});

// ================= SUBSCRIPTIONS =================
commitmentsRouter.get('/subscriptions', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const [subs, payments] = await Promise.all([
      db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).orderBy(asc(subscriptions.renewalDate)),
      db.select().from(subscriptionPayments).where(eq(subscriptionPayments.userId, userId)).orderBy(desc(subscriptionPayments.paidDate)),
    ]);

    const activeSubs = subs.filter((s) => s.status === 'active');
    const monthlyTotal = sumMoney(activeSubs.map((s) => monthlyEquivalent(s.amount, s.billingCycle)));
    const annualTotal = sumMoney(activeSubs.map((s) => annualEquivalent(s.amount, s.billingCycle)));

    return res.json({
      subscriptions: subs.map((s) => ({
        ...s,
        amountNum: fromMinor(toMinor(s.amount)),
        monthlyCost: monthlyEquivalent(s.amount, s.billingCycle),
        annualCost: annualEquivalent(s.amount, s.billingCycle),
      })),
      payments: payments.map((p) => ({ ...p, amountNum: fromMinor(toMinor(p.amount)) })),
      summary: {
        activeCount: activeSubs.length,
        pausedCount: subs.filter((s) => s.status === 'paused').length,
        cancelledCount: subs.filter((s) => s.status === 'cancelled').length,
        monthlyTotal,
        annualTotal,
      },
    });
  } catch (error) {
    console.error('List subscriptions error:', error);
    return res.status(500).json({ error: 'Failed to load subscriptions' });
  }
});

commitmentsRouter.post('/subscriptions', async (req: AuthRequest, res) => {
  const parsed = subscriptionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid subscription' });
  }
  try {
    const [created] = await db
      .insert(subscriptions)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        provider: parsed.data.provider,
        category: parsed.data.category,
        amount: toDecimalString(parsed.data.amount),
        billingCycle: parsed.data.billingCycle,
        startDate: parsed.data.startDate,
        renewalDate: parsed.data.renewalDate,
        paymentMethod: parsed.data.paymentMethod,
        status: parsed.data.status,
        lastUsedDate: parsed.data.lastUsedDate || null,
        notes: parsed.data.notes,
      })
      .returning();
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json({ subscription: created });
  } catch (error) {
    console.error('Create subscription error:', error);
    return res.status(500).json({ error: 'Failed to create subscription' });
  }
});

commitmentsRouter.put('/subscriptions/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = subscriptionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid subscription' });
  }
  try {
    const [updated] = await db
      .update(subscriptions)
      .set({
        name: parsed.data.name,
        provider: parsed.data.provider,
        category: parsed.data.category,
        amount: toDecimalString(parsed.data.amount),
        billingCycle: parsed.data.billingCycle,
        startDate: parsed.data.startDate,
        renewalDate: parsed.data.renewalDate,
        paymentMethod: parsed.data.paymentMethod,
        status: parsed.data.status,
        lastUsedDate: parsed.data.lastUsedDate ?? null,
        notes: parsed.data.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Subscription not found' });
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.json({ subscription: updated });
  } catch (error) {
    console.error('Update subscription error:', error);
    return res.status(500).json({ error: 'Failed to update subscription' });
  }
});

commitmentsRouter.post('/subscriptions/:id/log-usage', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const lastUsedDate =
    typeof req.body?.lastUsedDate === 'string' && isoDateRegex.test(req.body.lastUsedDate)
      ? req.body.lastUsedDate
      : getTodayISO();

  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const [updated] = await db
      .update(subscriptions)
      .set({ lastUsedDate, updatedAt: new Date() })
      .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Subscription not found' });
    return res.json({ subscription: updated });
  } catch (error) {
    console.error('Log usage error:', error);
    return res.status(500).json({ error: 'Failed to record usage date' });
  }
});

commitmentsRouter.post('/subscriptions/:id/record-payment', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });

  const paidDate =
    typeof req.body?.paidDate === 'string' && isoDateRegex.test(req.body.paidDate)
      ? req.body.paidDate
      : getTodayISO();
  const paymentMethod = typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod : undefined;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 300) : '';

  try {
    const userId = req.dbUser!.id;
    const result = await db.transaction(async (tx) => {
      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, userId)))
        .limit(1);

      if (!sub) return null;

      const amountStr = req.body?.amount ? toDecimalString(Number(req.body.amount)) : sub.amount;
      const [payment] = await tx
        .insert(subscriptionPayments)
        .values({
          userId,
          subscriptionId: sub.id,
          amount: amountStr,
          paidDate,
          paymentMethod: paymentMethod || sub.paymentMethod,
          notes: notes || `${sub.name} renewal payment`,
        })
        .returning();

      const nextRenewal = nextBillingDate(sub.renewalDate, sub.billingCycle);
      const [updatedSub] = await tx
        .update(subscriptions)
        .set({ renewalDate: nextRenewal, updatedAt: new Date() })
        .where(eq(subscriptions.id, sub.id))
        .returning();

      return { payment, subscription: updatedSub };
    });

    if (!result) return res.status(404).json({ error: 'Subscription not found' });
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json(result);
  } catch (error) {
    console.error('Record subscription payment error:', error);
    return res.status(500).json({ error: 'Failed to record subscription payment' });
  }
});

commitmentsRouter.delete('/subscriptions/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(subscriptions)
      .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Subscription not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete subscription error:', error);
    return res.status(500).json({ error: 'Failed to delete subscription' });
  }
});

// ================= LOANS & EMI =================
commitmentsRouter.get('/loans', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const [userLoans, userInsts, userPayments] = await Promise.all([
      db.select().from(loans).where(eq(loans.userId, userId)).orderBy(desc(loans.createdAt)),
      db.select().from(emiInstallments).where(eq(emiInstallments.userId, userId)).orderBy(asc(emiInstallments.installmentNumber)),
      db.select().from(emiPayments).where(eq(emiPayments.userId, userId)).orderBy(desc(emiPayments.paidDate)),
    ]);

    const enrichedLoans = userLoans.map((l) => {
      const insts = userInsts.filter((i) => i.loanId === l.id);
      const pays = userPayments.filter((p) => p.loanId === l.id);
      const principal = fromMinor(toMinor(l.principalAmount));
      const outstanding = fromMinor(toMinor(l.outstandingPrincipal));
      const paidPrincipal = Math.max(0, fromMinor(toMinor(principal) - toMinor(outstanding)));
      const paidCount = insts.filter((i) => i.status === 'paid').length;
      const pendingCount = insts.filter((i) => i.status === 'pending').length;
      const overdueCount = insts.filter((i) => i.status === 'overdue').length;
      const calc = calculateReducingBalanceEmi(
        principal,
        Number(l.annualInterestRate),
        l.tenureMonths
      );
      const nextDue = insts.find((i) => i.status !== 'paid') || null;

      return {
        ...l,
        principalNum: principal,
        rateNum: Number(l.annualInterestRate),
        emiNum: fromMinor(toMinor(l.emiAmount)),
        outstandingNum: outstanding,
        paidPrincipal,
        totalPayable: calc.totalPayable,
        totalInterest: calc.totalInterest,
        completionPct: principal > 0 ? Math.min(100, Math.round((paidPrincipal / principal) * 100)) : 0,
        paidCount,
        pendingCount,
        overdueCount,
        nextDue,
        installments: insts.map((i) => ({
          ...i,
          emiNum: fromMinor(toMinor(i.emiAmount)),
          principalNum: fromMinor(toMinor(i.principalComponent)),
          interestNum: fromMinor(toMinor(i.interestComponent)),
          remainingNum: fromMinor(toMinor(i.remainingPrincipal)),
        })),
        payments: pays.map((p) => ({ ...p, amountNum: fromMinor(toMinor(p.amount)) })),
      };
    });

    return res.json({ loans: enrichedLoans });
  } catch (error) {
    console.error('List loans error:', error);
    return res.status(500).json({ error: 'Failed to load loans' });
  }
});

commitmentsRouter.post('/loans', async (req: AuthRequest, res) => {
  const parsed = loanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid loan input' });
  }

  try {
    const userId = req.dbUser!.id;
    const today = getTodayISO();
    const { emi } = calculateReducingBalanceEmi(
      parsed.data.principalAmount,
      parsed.data.annualInterestRate,
      parsed.data.tenureMonths
    );
    const schedule = generateRepaymentSchedule(
      parsed.data.principalAmount,
      parsed.data.annualInterestRate,
      parsed.data.tenureMonths,
      parsed.data.startDate,
      parsed.data.emiDueDay
    );

    const createdLoan = await db.transaction(async (tx) => {
      const [loanRow] = await tx
        .insert(loans)
        .values({
          userId,
          loanName: parsed.data.loanName,
          lenderName: parsed.data.lenderName,
          loanType: parsed.data.loanType,
          principalAmount: toDecimalString(parsed.data.principalAmount),
          annualInterestRate: parsed.data.annualInterestRate.toFixed(3),
          startDate: parsed.data.startDate,
          tenureMonths: parsed.data.tenureMonths,
          emiAmount: toDecimalString(emi),
          emiDueDay: parsed.data.emiDueDay,
          outstandingPrincipal: toDecimalString(parsed.data.principalAmount),
          status: 'active',
        })
        .returning();

      // Never auto-mark installments paid without a recorded payment
      const instRows = schedule.map((row) => ({
        userId,
        loanId: loanRow.id,
        installmentNumber: row.installmentNumber,
        dueDate: row.dueDate,
        emiAmount: toDecimalString(row.emiAmount),
        principalComponent: toDecimalString(row.principalComponent),
        interestComponent: toDecimalString(row.interestComponent),
        remainingPrincipal: toDecimalString(row.remainingPrincipal),
        status: row.dueDate < today ? 'overdue' : 'pending',
        paidDate: null,
      }));

      if (instRows.length > 0) {
        await tx.insert(emiInstallments).values(instRows);
      }

      return loanRow;
    });

    await syncUserAlertsAndReminders(userId);
    return res.status(201).json({ loan: createdLoan });
  } catch (error) {
    console.error('Create loan error:', error);
    return res.status(500).json({ error: 'Failed to create loan and repayment schedule' });
  }
});

commitmentsRouter.post('/loans/:id/pay-installment', async (req: AuthRequest, res) => {
  const loanId = Number(req.params.id);
  const installmentId = Number(req.body?.installmentId);
  if (!Number.isInteger(loanId) || !Number.isInteger(installmentId)) {
    return res.status(400).json({ error: 'Valid loan and installment IDs are required' });
  }

  const paidDate =
    typeof req.body?.paidDate === 'string' && isoDateRegex.test(req.body.paidDate)
      ? req.body.paidDate
      : getTodayISO();
  const paymentMethod =
    typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
      ? req.body.paymentMethod.trim()
      : 'Bank Transfer';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : '';

  try {
    const userId = req.dbUser!.id;
    const outcome = await db.transaction(async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(and(eq(loans.id, loanId), eq(loans.userId, userId)))
        .limit(1);
      if (!loan) return { error: 'Loan not found', status: 404 as const };

      const [inst] = await tx
        .select()
        .from(emiInstallments)
        .where(
          and(
            eq(emiInstallments.id, installmentId),
            eq(emiInstallments.loanId, loanId),
            eq(emiInstallments.userId, userId)
          )
        )
        .limit(1);

      if (!inst) return { error: 'Installment not found', status: 404 as const };
      if (inst.status === 'paid') {
        return { error: 'Installment has already been recorded as paid', status: 409 as const };
      }

      await tx
        .update(emiInstallments)
        .set({ status: 'paid', paidDate, updatedAt: new Date() })
        .where(eq(emiInstallments.id, inst.id));

      const [payment] = await tx
        .insert(emiPayments)
        .values({
          userId,
          loanId,
          installmentId: inst.id,
          amount: inst.emiAmount,
          paidDate,
          paymentMethod,
          paymentType: 'emi',
          notes: notes || `Installment #${inst.installmentNumber} paid`,
        })
        .returning();

      const nextOutstandingMinor = Math.max(
        0,
        toMinor(loan.outstandingPrincipal) - toMinor(inst.principalComponent)
      );
      const nextStatus = nextOutstandingMinor === 0 ? 'closed' : 'active';

      const [updatedLoan] = await tx
        .update(loans)
        .set({
          outstandingPrincipal: toDecimalString(fromMinor(nextOutstandingMinor)),
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(loans.id, loan.id))
        .returning();

      return { payment, loan: updatedLoan };
    });

    if ('error' in outcome) {
      return res.status(outcome.status ?? 400).json({ error: outcome.error });
    }
    await syncUserAlertsAndReminders(userId);
    return res.status(201).json(outcome);
  } catch (error) {
    console.error('Pay EMI installment error:', error);
    return res.status(500).json({ error: 'Failed to record EMI payment' });
  }
});

commitmentsRouter.post('/loans/:id/prepayment', async (req: AuthRequest, res) => {
  const loanId = Number(req.params.id);
  const amount = Number(req.body?.amount);
  if (!Number.isInteger(loanId) || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid loan ID and positive prepayment amount required' });
  }

  const paidDate =
    typeof req.body?.paidDate === 'string' && isoDateRegex.test(req.body.paidDate)
      ? req.body.paidDate
      : getTodayISO();
  const paymentMethod =
    typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
      ? req.body.paymentMethod.trim()
      : 'Bank Transfer';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : 'Principal prepayment';

  try {
    const userId = req.dbUser!.id;
    const outcome = await db.transaction(async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(and(eq(loans.id, loanId), eq(loans.userId, userId)))
        .limit(1);
      if (!loan) return { error: 'Loan not found', status: 404 as const };

      const currOutMinor = toMinor(loan.outstandingPrincipal);
      const prepayMinor = Math.min(currOutMinor, toMinor(amount));
      if (prepayMinor <= 0) {
        return { error: 'Loan has no remaining principal', status: 400 as const };
      }

      const [payment] = await tx
        .insert(emiPayments)
        .values({
          userId,
          loanId,
          installmentId: null,
          amount: toDecimalString(fromMinor(prepayMinor)),
          paidDate,
          paymentMethod,
          paymentType: 'prepayment',
          notes,
        })
        .returning();

      const nextOutMinor = Math.max(0, currOutMinor - prepayMinor);
      const nextOut = fromMinor(nextOutMinor);

      // Remove future unpaid installments and re-amortize remaining balance at current EMI
      const existingInsts = await tx
        .select()
        .from(emiInstallments)
        .where(and(eq(emiInstallments.loanId, loanId), eq(emiInstallments.userId, userId)))
        .orderBy(asc(emiInstallments.installmentNumber));

      const paidInsts = existingInsts.filter((i) => i.status === 'paid');
      const unpaidInsts = existingInsts.filter((i) => i.status !== 'paid');
      for (const u of unpaidInsts) {
        await tx.delete(emiInstallments).where(eq(emiInstallments.id, u.id));
      }

      if (nextOutMinor > 0) {
        const r = Number(loan.annualInterestRate) / 12 / 100;
        const emiMinor = toMinor(loan.emiAmount);
        let balMinor = nextOutMinor;
        let instNum = paidInsts.length;
        const anchorDate =
          paidInsts.length > 0 ? paidInsts[paidInsts.length - 1].dueDate : loan.startDate;
        const newInsts: Array<typeof emiInstallments.$inferInsert> = [];
        let step = 0;

        while (balMinor > 0 && step < 480) {
          step++;
          instNum++;
          const interestMinor = Math.round(balMinor * r);
          let principalMinor = Math.max(100, emiMinor - interestMinor);
          let actualEmiMinor = emiMinor;
          if (principalMinor >= balMinor) {
            principalMinor = balMinor;
            actualEmiMinor = principalMinor + interestMinor;
          }
          balMinor = Math.max(0, balMinor - principalMinor);
          const dueDate = addMonthsISO(anchorDate, step, loan.emiDueDay);
          newInsts.push({
            userId,
            loanId,
            installmentNumber: instNum,
            dueDate,
            emiAmount: toDecimalString(fromMinor(actualEmiMinor)),
            principalComponent: toDecimalString(fromMinor(principalMinor)),
            interestComponent: toDecimalString(fromMinor(interestMinor)),
            remainingPrincipal: toDecimalString(fromMinor(balMinor)),
            status: dueDate < getTodayISO() ? 'overdue' : 'pending',
            paidDate: null,
          });
        }

        if (newInsts.length > 0) {
          await tx.insert(emiInstallments).values(newInsts);
        }
      }

      const [updatedLoan] = await tx
        .update(loans)
        .set({
          outstandingPrincipal: toDecimalString(nextOut),
          status: nextOutMinor === 0 ? 'closed' : 'active',
          updatedAt: new Date(),
        })
        .where(eq(loans.id, loanId))
        .returning();

      return { payment, loan: updatedLoan };
    });

    if ('error' in outcome) {
      return res.status(outcome.status ?? 400).json({ error: outcome.error });
    }
    return res.status(201).json(outcome);
  } catch (error) {
    console.error('Prepayment error:', error);
    return res.status(500).json({ error: 'Failed to record loan prepayment' });
  }
});

commitmentsRouter.delete('/loans/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(loans)
      .where(and(eq(loans.id, id), eq(loans.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Loan not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete loan error:', error);
    return res.status(500).json({ error: 'Failed to delete loan' });
  }
});

// ================= BILLS & PAYMENT CALENDAR =================
commitmentsRouter.get('/bills', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    await syncUserAlertsAndReminders(userId);
    const [userBills, userReminders] = await Promise.all([
      db.select().from(bills).where(eq(bills.userId, userId)).orderBy(asc(bills.dueDate)),
      db
        .select()
        .from(financialReminders)
        .where(eq(financialReminders.userId, userId))
        .orderBy(asc(financialReminders.dueDate)),
    ]);

    return res.json({
      bills: userBills.map((b) => ({ ...b, amountNum: fromMinor(toMinor(b.amount)) })),
      reminders: userReminders.map((r) => ({ ...r, amountNum: fromMinor(toMinor(r.amount)) })),
    });
  } catch (error) {
    console.error('List bills error:', error);
    return res.status(500).json({ error: 'Failed to load bills and reminders' });
  }
});

commitmentsRouter.post('/bills', async (req: AuthRequest, res) => {
  const parsed = billSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bill data' });
  }
  try {
    const today = getTodayISO();
    const computedStatus =
      parsed.data.status === 'paid'
        ? 'paid'
        : parsed.data.dueDate < today
          ? 'overdue'
          : 'upcoming';

    const [created] = await db
      .insert(bills)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        category: parsed.data.category,
        amount: toDecimalString(parsed.data.amount),
        dueDate: parsed.data.dueDate,
        isRecurring: parsed.data.isRecurring,
        recurrence: parsed.data.recurrence,
        status: computedStatus,
        paidDate: computedStatus === 'paid' ? today : null,
        paymentMethod: parsed.data.paymentMethod,
        notes: parsed.data.notes,
      })
      .returning();
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json({ bill: created });
  } catch (error) {
    console.error('Create bill error:', error);
    return res.status(500).json({ error: 'Failed to create bill' });
  }
});

commitmentsRouter.put('/bills/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = billSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bill data' });
  }
  try {
    const [updated] = await db
      .update(bills)
      .set({
        title: parsed.data.title,
        category: parsed.data.category,
        amount: toDecimalString(parsed.data.amount),
        dueDate: parsed.data.dueDate,
        isRecurring: parsed.data.isRecurring,
        recurrence: parsed.data.recurrence,
        status: parsed.data.status,
        paymentMethod: parsed.data.paymentMethod,
        notes: parsed.data.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(bills.id, id), eq(bills.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Bill not found' });
    return res.json({ bill: updated });
  } catch (error) {
    console.error('Update bill error:', error);
    return res.status(500).json({ error: 'Failed to update bill' });
  }
});

commitmentsRouter.post('/bills/:id/mark-paid', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });

  const paidDate =
    typeof req.body?.paidDate === 'string' && isoDateRegex.test(req.body.paidDate)
      ? req.body.paidDate
      : getTodayISO();
  const recordExpense = Boolean(req.body?.recordExpense);

  try {
    const userId = req.dbUser!.id;
    const outcome = await db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.id, id), eq(bills.userId, userId)))
        .limit(1);
      if (!bill) return null;

      const [updated] = await tx
        .update(bills)
        .set({ status: 'paid', paidDate, updatedAt: new Date() })
        .where(eq(bills.id, bill.id))
        .returning();

      if (recordExpense) {
        const expenseCat = bill.category === 'Rent' ? 'Rent' : 'Utilities';
        await tx.insert(expenses).values({
          userId,
          title: bill.title,
          amount: bill.amount,
          category: expenseCat,
          date: paidDate,
          paymentMethod: bill.paymentMethod,
          notes: `Bill settled (${bill.category})`,
        });
      }

      if (bill.isRecurring && bill.recurrence !== 'one-time') {
        const months = bill.recurrence === 'yearly' ? 12 : bill.recurrence === 'quarterly' ? 3 : 1;
        const nextDue = addMonthsISO(bill.dueDate, months);
        await tx.insert(bills).values({
          userId,
          title: bill.title,
          category: bill.category,
          amount: bill.amount,
          dueDate: nextDue,
          isRecurring: true,
          recurrence: bill.recurrence,
          status: 'upcoming',
          paymentMethod: bill.paymentMethod,
          notes: bill.notes,
        });
      }

      return updated;
    });

    if (!outcome) return res.status(404).json({ error: 'Bill not found' });
    await syncUserAlertsAndReminders(userId);
    return res.json({ bill: outcome });
  } catch (error) {
    console.error('Mark bill paid error:', error);
    return res.status(500).json({ error: 'Failed to mark bill as paid' });
  }
});

commitmentsRouter.delete('/bills/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(bills)
      .where(and(eq(bills.id, id), eq(bills.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Bill not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete bill error:', error);
    return res.status(500).json({ error: 'Failed to delete bill' });
  }
});

// Custom Financial Reminders (deduplicated)
commitmentsRouter.post('/reminders', async (req: AuthRequest, res) => {
  const parsed = reminderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reminder' });
  }
  try {
    const normalizedTitle = parsed.data.title.toLowerCase().replace(/\s+/g, '-');
    const dedupeKey = `custom:${normalizedTitle}:${parsed.data.dueDate}`;
    const today = getTodayISO();

    const [created] = await db
      .insert(financialReminders)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        sourceType: 'custom',
        amount: toDecimalString(parsed.data.amount),
        dueDate: parsed.data.dueDate,
        status: parsed.data.dueDate < today ? 'overdue' : 'upcoming',
        notes: parsed.data.notes,
        dedupeKey,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      return res.status(409).json({ error: 'A reminder for this payment on the same date already exists.' });
    }
    return res.status(201).json({ reminder: created });
  } catch (error) {
    console.error('Create reminder error:', error);
    return res.status(500).json({ error: 'Failed to create reminder' });
  }
});

commitmentsRouter.put('/reminders/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const status = req.body?.status;
  if (!['upcoming', 'completed', 'overdue'].includes(status)) {
    return res.status(400).json({ error: 'Invalid reminder status' });
  }
  try {
    const [updated] = await db
      .update(financialReminders)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(financialReminders.id, id), eq(financialReminders.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Reminder not found' });
    return res.json({ reminder: updated });
  } catch (error) {
    console.error('Update reminder error:', error);
    return res.status(500).json({ error: 'Failed to update reminder' });
  }
});

commitmentsRouter.delete('/reminders/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    await db
      .delete(financialReminders)
      .where(and(eq(financialReminders.id, id), eq(financialReminders.userId, req.dbUser!.id)));
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete reminder error:', error);
    return res.status(500).json({ error: 'Failed to delete reminder' });
  }
});

// ================= SAVINGS GOALS =================
commitmentsRouter.get('/goals', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const [goals, contributions] = await Promise.all([
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)).orderBy(asc(savingsGoals.targetDate)),
      db
        .select()
        .from(savingsContributions)
        .where(eq(savingsContributions.userId, userId))
        .orderBy(desc(savingsContributions.contributionDate)),
    ]);

    const today = getTodayISO();
    const enriched = goals.map((g) => {
      const target = fromMinor(toMinor(g.targetAmount));
      const current = fromMinor(toMinor(g.currentAmount));
      const remaining = Math.max(0, fromMinor(toMinor(target) - toMinor(current)));
      const progressPct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;

      const [ty, tm] = g.targetDate.split('-').map(Number);
      const [cy, cm] = today.split('-').map(Number);
      const monthsRemaining = Math.max(1, (ty - cy) * 12 + (tm - cm));
      const requiredMonthlySavings =
        remaining > 0 ? fromMinor(Math.ceil((toMinor(remaining)) / monthsRemaining)) : 0;

      const goalContribs = contributions
        .filter((c) => c.goalId === g.id)
        .map((c) => ({ ...c, amountNum: fromMinor(toMinor(c.amount)) }));

      return {
        ...g,
        targetNum: target,
        currentNum: current,
        remaining,
        progressPct,
        monthsRemaining,
        requiredMonthlySavings,
        contributions: goalContribs,
      };
    });

    return res.json({ goals: enriched });
  } catch (error) {
    console.error('List goals error:', error);
    return res.status(500).json({ error: 'Failed to load savings goals' });
  }
});

commitmentsRouter.post('/goals', async (req: AuthRequest, res) => {
  const parsed = goalSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid savings goal' });
  }
  try {
    const status = parsed.data.currentAmount >= parsed.data.targetAmount ? 'completed' : 'active';
    const [created] = await db
      .insert(savingsGoals)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        targetAmount: toDecimalString(parsed.data.targetAmount),
        currentAmount: toDecimalString(parsed.data.currentAmount),
        targetDate: parsed.data.targetDate,
        description: parsed.data.description,
        status,
      })
      .returning();
    await syncUserAlertsAndReminders(req.dbUser!.id);
    return res.status(201).json({ goal: created });
  } catch (error) {
    console.error('Create goal error:', error);
    return res.status(500).json({ error: 'Failed to create savings goal' });
  }
});

commitmentsRouter.put('/goals/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const parsed = goalSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid savings goal' });
  }
  try {
    const status = parsed.data.currentAmount >= parsed.data.targetAmount ? 'completed' : 'active';
    const [updated] = await db
      .update(savingsGoals)
      .set({
        name: parsed.data.name,
        targetAmount: toDecimalString(parsed.data.targetAmount),
        currentAmount: toDecimalString(parsed.data.currentAmount),
        targetDate: parsed.data.targetDate,
        description: parsed.data.description,
        status,
        updatedAt: new Date(),
      })
      .where(and(eq(savingsGoals.id, id), eq(savingsGoals.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Savings goal not found' });
    return res.json({ goal: updated });
  } catch (error) {
    console.error('Update goal error:', error);
    return res.status(500).json({ error: 'Failed to update savings goal' });
  }
});

commitmentsRouter.post('/goals/:id/contribute', async (req: AuthRequest, res) => {
  const goalId = Number(req.params.id);
  const amount = Number(req.body?.amount);
  if (!Number.isInteger(goalId) || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid goal ID and positive contribution amount required' });
  }
  const contributionDate =
    typeof req.body?.contributionDate === 'string' && isoDateRegex.test(req.body.contributionDate)
      ? req.body.contributionDate
      : getTodayISO();
  const paymentMethod =
    typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
      ? req.body.paymentMethod.trim()
      : 'Bank Transfer';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : '';

  try {
    const userId = req.dbUser!.id;
    const outcome = await db.transaction(async (tx) => {
      const [goal] = await tx
        .select()
        .from(savingsGoals)
        .where(and(eq(savingsGoals.id, goalId), eq(savingsGoals.userId, userId)))
        .limit(1);
      if (!goal) return null;

      const [contribution] = await tx
        .insert(savingsContributions)
        .values({
          userId,
          goalId,
          amount: toDecimalString(amount),
          contributionDate,
          paymentMethod,
          notes,
        })
        .returning();

      const nextCurrentMinor = toMinor(goal.currentAmount) + toMinor(amount);
      const nextStatus = nextCurrentMinor >= toMinor(goal.targetAmount) ? 'completed' : 'active';

      const [updatedGoal] = await tx
        .update(savingsGoals)
        .set({
          currentAmount: toDecimalString(fromMinor(nextCurrentMinor)),
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(savingsGoals.id, goalId))
        .returning();

      return { contribution, goal: updatedGoal };
    });

    if (!outcome) return res.status(404).json({ error: 'Savings goal not found' });
    await syncUserAlertsAndReminders(userId);
    return res.status(201).json(outcome);
  } catch (error) {
    console.error('Goal contribution error:', error);
    return res.status(500).json({ error: 'Failed to add contribution' });
  }
});

commitmentsRouter.delete('/goals/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    const deleted = await db
      .delete(savingsGoals)
      .where(and(eq(savingsGoals.id, id), eq(savingsGoals.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Goal not found' });
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete goal error:', error);
    return res.status(500).json({ error: 'Failed to delete goal' });
  }
});

// ================= NOTIFICATIONS =================
commitmentsRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    await syncUserAlertsAndReminders(userId);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt));
    return res.json({ notifications: rows });
  } catch (error) {
    console.error('List notifications error:', error);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
});

commitmentsRouter.post('/notifications/:id/read', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  const isRead = typeof req.body?.isRead === 'boolean' ? req.body.isRead : true;
  try {
    const [updated] = await db
      .update(notifications)
      .set({ isRead, updatedAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Notification not found' });
    return res.json({ notification: updated });
  } catch (error) {
    console.error('Read notification error:', error);
    return res.status(500).json({ error: 'Failed to update notification' });
  }
});

commitmentsRouter.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true, updatedAt: new Date() })
      .where(eq(notifications.userId, req.dbUser!.id));
    return res.json({ updated: true });
  } catch (error) {
    console.error('Read-all notifications error:', error);
    return res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

commitmentsRouter.delete('/notifications/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
  try {
    await db
      .delete(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.dbUser!.id)));
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete notification error:', error);
    return res.status(500).json({ error: 'Failed to delete notification' });
  }
});
