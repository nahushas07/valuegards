import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  bills,
  budgets,
  categories,
  emiInstallments,
  emiPayments,
  expenses,
  financialReminders,
  income,
  loans,
  notifications,
  savingsContributions,
  savingsGoals,
  subscriptionPayments,
  subscriptions,
  users,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  addDaysISO,
  addMonthsISO,
  calculateReducingBalanceEmi,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  generateRepaymentSchedule,
  getTodayISO,
  toDecimalString,
} from '../lib/finance.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  dbUser?: DbUser;
  authProvider?: 'firebase' | 'session';
}

// Ephemeral in-memory fallback secret if SESSION_SECRET is unset
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const storedBuf = Buffer.from(keyHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (storedBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(storedBuf, derived);
}

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function createSessionToken(user: { id: number; uid: string; email: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'VG' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.uid,
      uid: user.id,
      email: user.email,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifySessionToken(
  token: string
): { sub: string; uid: number; email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (typeof parsed.sub !== 'string' || typeof parsed.uid !== 'number') return null;
    return { sub: parsed.sub, uid: parsed.uid, email: parsed.email };
  } catch {
    return null;
  }
}

export function sanitizeUser(user: DbUser) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    fullName: user.fullName,
    currency: user.currency,
    dateFormat: user.dateFormat,
    isDemo: user.isDemo,
    hasPassword: Boolean(user.passwordHash),
    notifyEmi: user.notifyEmi,
    notifySubscriptions: user.notifySubscriptions,
    notifyBudgets: user.notifyBudgets,
    notifyBills: user.notifyBills,
    notifyGoals: user.notifyGoals,
    createdAt: user.createdAt,
  };
}

export async function ensureDefaultCategories(userId: number) {
  const rows = [
    ...DEFAULT_INCOME_CATEGORIES.map((name) => ({
      userId,
      name,
      type: 'income',
      isCustom: false,
    })),
    ...DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
      userId,
      name,
      type: 'expense',
      isCustom: false,
    })),
  ];
  await db.insert(categories).values(rows).onConflictDoNothing();
}

export async function upsertFirebaseUser(uid: string, email: string, fullName: string): Promise<DbUser> {
  try {
    const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingByEmail.length > 0 && existingByEmail[0].uid !== uid) {
      const updated = await db
        .update(users)
        .set({ uid, fullName: existingByEmail[0].fullName || fullName, updatedAt: new Date() })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return updated[0];
    }

    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: fullName || email.split('@')[0] || 'Account Holder',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning();

    await ensureDefaultCategories(result[0].id);
    return result[0];
  } catch (error) {
    console.error('Failed to upsert Firebase user:', error);
    throw new Error('Authentication synchronization failed.', { cause: error });
  }
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // 1. Try server-signed local session token first (fast path)
  const localClaims = verifySessionToken(token);
  if (localClaims) {
    try {
      const found = await db.select().from(users).where(eq(users.id, localClaims.uid)).limit(1);
      if (found.length === 0 || found[0].uid !== localClaims.sub) {
        return res.status(401).json({ error: 'Session is no longer valid' });
      }
      req.dbUser = found[0];
      req.authProvider = 'session';
      return next();
    } catch (error) {
      console.error('Session lookup failed:', error);
      return res.status(500).json({ error: 'Failed to verify session' });
    }
  }

  // 2. Otherwise verify Firebase Auth ID Token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@users.valueguards.local`;
    const name = decoded.name || email.split('@')[0];
    const dbUser = await upsertFirebaseUser(decoded.uid, email, name);
    req.dbUser = dbUser;
    req.authProvider = 'firebase';
    return next();
  } catch (error) {
    console.error('Token verification failed:', error);
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
};

/**
 * Seeds a realistic, clearly marked demo account (demo@valueguards.local)
 * so users can evaluate every chart, loan schedule, leak detector, and report immediately.
 */
export async function getOrSeedDemoUser(): Promise<DbUser> {
  const demoUid = 'demo_valueguards_primary';
  const demoEmail = 'demo@valueguards.local';

  const existing = await db.select().from(users).where(eq(users.uid, demoUid)).limit(1);
  if (existing.length > 0) {
    const existingIncome = await db
      .select({ id: income.id })
      .from(income)
      .where(eq(income.userId, existing[0].id))
      .limit(1);
    if (existingIncome.length > 0) {
      return existing[0];
    }
    await populateDemoFinancialData(existing[0].id);
    return existing[0];
  }

  const demoPasswordHash = await hashPassword(crypto.randomBytes(24).toString('hex'));
  const inserted = await db
    .insert(users)
    .values({
      uid: demoUid,
      email: demoEmail,
      fullName: 'Arjun Mehta (Demo)',
      passwordHash: demoPasswordHash,
      currency: 'INR',
      dateFormat: 'DD/MM/YYYY',
      isDemo: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { isDemo: true, updatedAt: new Date() },
    })
    .returning();

  await ensureDefaultCategories(inserted[0].id);
  await populateDemoFinancialData(inserted[0].id);
  return inserted[0];
}

async function populateDemoFinancialData(userId: number) {
  const today = getTodayISO();
  const currentMonth = today.slice(0, 7);

  // Build 6 months of realistic income & expense records relative to today
  const incomeRows: Array<typeof income.$inferInsert> = [];
  const expenseRows: Array<typeof expenses.$inferInsert> = [];

  for (let offset = 5; offset >= 0; offset--) {
    const monthAnchor = addMonthsISO(today, -offset, 1);
    const m1 = monthAnchor.slice(0, 7);

    incomeRows.push({
      userId,
      title: 'Monthly Salary — Apex Systems',
      amount: offset === 0 ? '125000.00' : '118000.00',
      category: 'Salary',
      dateReceived: `${m1}-01`,
      paymentMethod: 'Bank Transfer',
      description: 'Sample net monthly salary credit',
    });

    if (offset % 2 === 0) {
      incomeRows.push({
        userId,
        title: 'Product Architecture Advisory',
        amount: offset === 0 ? '24000.00' : '18500.00',
        category: 'Freelancing',
        dateReceived: `${m1}-14`,
        paymentMethod: 'Bank Transfer',
        description: 'Sample consulting milestone',
      });
    }

    if (offset === 1 || offset === 4) {
      incomeRows.push({
        userId,
        title: 'Index Fund Dividend Credit',
        amount: '6400.00',
        category: 'Investment Returns',
        dateReceived: `${m1}-20`,
        paymentMethod: 'Bank Transfer',
        description: 'Sample quarterly dividend payout',
      });
    }

    const foodBase = offset === 0 ? 11400 : 8800 + (offset % 3) * 700;
    const transportBase = offset === 0 ? 5200 : 4100 + (offset % 2) * 500;
    const shoppingBase = offset === 0 ? 9600 : 6200 + (offset % 3) * 1400;

    expenseRows.push(
      {
        userId,
        title: 'Apartment Rent — Indiranagar',
        amount: '28000.00',
        category: 'Rent',
        date: `${m1}-03`,
        paymentMethod: 'Bank Transfer',
        notes: 'Monthly residential lease',
      },
      {
        userId,
        title: 'Organic Groceries & Fresh Produce',
        amount: toDecimalString(foodBase * 0.62),
        category: 'Food',
        date: `${m1}-06`,
        paymentMethod: 'UPI',
        notes: 'Household supermarket orders',
      },
      {
        userId,
        title: 'Dining & Coffee Meetings',
        amount: toDecimalString(foodBase * 0.38),
        category: 'Food',
        date: `${m1}-16`,
        paymentMethod: 'Credit Card',
        notes: 'Weekend dining and cafes',
      },
      {
        userId,
        title: 'Fuel & Metro Commute',
        amount: toDecimalString(transportBase),
        category: 'Transportation',
        date: `${m1}-09`,
        paymentMethod: 'UPI',
        notes: 'Daily commute and petrol',
      },
      {
        userId,
        title: 'Electricity, Water & Fiber',
        amount: toDecimalString(4200 + (offset % 2) * 350),
        category: 'Utilities',
        date: `${m1}-11`,
        paymentMethod: 'UPI',
        notes: 'Monthly household utilities',
      },
      {
        userId,
        title: 'Apparel & Home Essentials',
        amount: toDecimalString(shoppingBase),
        category: 'Shopping',
        date: `${m1}-18`,
        paymentMethod: 'Credit Card',
        notes: 'Household and personal purchases',
      },
      {
        userId,
        title: 'Preventive Health & Pharmacy',
        amount: toDecimalString(offset === 0 ? 2800 : 1900),
        category: 'Healthcare',
        date: `${m1}-12`,
        paymentMethod: 'Debit Card',
        notes: 'Health checkup and pharmacy',
      },
      {
        userId,
        title: 'Books & Technical Courses',
        amount: toDecimalString(offset === 0 ? 3200 : 2100),
        category: 'Education',
        date: `${m1}-15`,
        paymentMethod: 'Credit Card',
        notes: 'Professional learning materials',
      }
    );
  }

  await db.insert(income).values(incomeRows);
  await db.insert(expenses).values(expenseRows);

  // Budgets for current month
  await db.insert(budgets).values([
    {
      userId,
      name: 'Monthly Food & Dining',
      category: 'Food',
      period: 'monthly',
      limitAmount: '12500.00',
      month: currentMonth,
      alertThreshold: 80,
    },
    {
      userId,
      name: 'Monthly Shopping Cap',
      category: 'Shopping',
      period: 'monthly',
      limitAmount: '8500.00',
      month: currentMonth,
      alertThreshold: 80,
    },
    {
      userId,
      name: 'Transportation Budget',
      category: 'Transportation',
      period: 'monthly',
      limitAmount: '6000.00',
      month: currentMonth,
      alertThreshold: 80,
    },
    {
      userId,
      name: 'Utilities & Bills',
      category: 'Utilities',
      period: 'monthly',
      limitAmount: '5500.00',
      month: currentMonth,
      alertThreshold: 85,
    },
    {
      userId,
      name: 'Healthcare Reserve',
      category: 'Healthcare',
      period: 'monthly',
      limitAmount: '5000.00',
      month: currentMonth,
      alertThreshold: 80,
    },
  ]);

  // Subscriptions (including duplicate streaming & older lastUsedDate for Subscription Leak Detector)
  const insertedSubs = await db
    .insert(subscriptions)
    .values([
      {
        userId,
        name: 'Netflix Ultra HD',
        provider: 'Netflix',
        category: 'Streaming',
        amount: '649.00',
        billingCycle: 'monthly',
        startDate: addMonthsISO(today, -14),
        renewalDate: addDaysISO(today, 4),
        paymentMethod: 'Credit Card',
        status: 'active',
        lastUsedDate: addDaysISO(today, -3),
        notes: 'Family 4K plan',
      },
      {
        userId,
        name: 'Amazon Prime',
        provider: 'Amazon',
        category: 'Streaming',
        amount: '1499.00',
        billingCycle: 'yearly',
        startDate: addMonthsISO(today, -8),
        renewalDate: addMonthsISO(today, 4),
        paymentMethod: 'Credit Card',
        status: 'active',
        lastUsedDate: addDaysISO(today, -52),
        notes: 'Prime Video + shopping delivery',
      },
      {
        userId,
        name: 'YouTube Premium',
        provider: 'Google',
        category: 'Streaming',
        amount: '149.00',
        billingCycle: 'monthly',
        startDate: addMonthsISO(today, -10),
        renewalDate: addDaysISO(today, 9),
        paymentMethod: 'UPI',
        status: 'active',
        lastUsedDate: addDaysISO(today, -1),
        notes: 'Ad-free video & music',
      },
      {
        userId,
        name: 'Spotify Duo',
        provider: 'Spotify',
        category: 'Music',
        amount: '149.00',
        billingCycle: 'monthly',
        startDate: addMonthsISO(today, -11),
        renewalDate: addDaysISO(today, 12),
        paymentMethod: 'UPI',
        status: 'active',
        lastUsedDate: addDaysISO(today, -47),
        notes: 'Music streaming plan',
      },
      {
        userId,
        name: 'Cloud Drive 2TB',
        provider: 'Google One',
        category: 'Cloud Storage',
        amount: '650.00',
        billingCycle: 'monthly',
        startDate: addMonthsISO(today, -18),
        renewalDate: addDaysISO(today, 6),
        paymentMethod: 'Credit Card',
        status: 'active',
        lastUsedDate: addDaysISO(today, -2),
        notes: 'Encrypted document & photo backups',
      },
      {
        userId,
        name: 'Design Suite Pro',
        provider: 'Figma',
        category: 'Software',
        amount: '1250.00',
        billingCycle: 'monthly',
        startDate: addMonthsISO(today, -9),
        renewalDate: addDaysISO(today, 15),
        paymentMethod: 'Credit Card',
        status: 'active',
        lastUsedDate: addDaysISO(today, -64),
        notes: 'Side-project design tooling',
      },
      {
        userId,
        name: 'Digital Business Press',
        provider: 'Mint Digital',
        category: 'News & Reading',
        amount: '1999.00',
        billingCycle: 'yearly',
        startDate: addMonthsISO(today, -6),
        renewalDate: addMonthsISO(today, 6),
        paymentMethod: 'Card',
        status: 'paused',
        lastUsedDate: addDaysISO(today, -90),
        notes: 'Paused until next quarter',
      },
    ])
    .returning();

  // Subscription payment history
  const subPaymentRows: Array<typeof subscriptionPayments.$inferInsert> = [];
  for (const s of insertedSubs.slice(0, 5)) {
    subPaymentRows.push({
      userId,
      subscriptionId: s.id,
      amount: s.amount,
      paidDate: addMonthsISO(today, -1),
      paymentMethod: s.paymentMethod,
      notes: 'Previous billing cycle charge',
    });
  }
  await db.insert(subscriptionPayments).values(subPaymentRows);

  // Loans + Real reducing-balance schedules with first few installments paid
  const loanSpecs = [
    {
      loanName: 'Honda Elevate Vehicle Loan',
      lenderName: 'HDFC Bank',
      loanType: 'Vehicle',
      principalAmount: 650000,
      annualInterestRate: 9.1,
      startDate: addMonthsISO(today, -6, 1),
      tenureMonths: 48,
      emiDueDay: 7,
      paidCount: 5,
    },
    {
      loanName: 'Executive MBA Education Loan',
      lenderName: 'State Bank of India',
      loanType: 'Education',
      principalAmount: 320000,
      annualInterestRate: 8.4,
      startDate: addMonthsISO(today, -4, 1),
      tenureMonths: 36,
      emiDueDay: 12,
      paidCount: 3,
    },
  ];

  for (const spec of loanSpecs) {
    const calc = calculateReducingBalanceEmi(
      spec.principalAmount,
      spec.annualInterestRate,
      spec.tenureMonths
    );
    const schedule = generateRepaymentSchedule(
      spec.principalAmount,
      spec.annualInterestRate,
      spec.tenureMonths,
      spec.startDate,
      spec.emiDueDay
    );

    const paidRows = schedule.slice(0, spec.paidCount);
    const currentOutstanding =
      paidRows.length > 0
        ? paidRows[paidRows.length - 1].remainingPrincipal
        : spec.principalAmount;

    const [createdLoan] = await db
      .insert(loans)
      .values({
        userId,
        loanName: spec.loanName,
        lenderName: spec.lenderName,
        loanType: spec.loanType,
        principalAmount: toDecimalString(spec.principalAmount),
        annualInterestRate: spec.annualInterestRate.toFixed(3),
        startDate: spec.startDate,
        tenureMonths: spec.tenureMonths,
        emiAmount: toDecimalString(calc.emi),
        emiDueDay: spec.emiDueDay,
        outstandingPrincipal: toDecimalString(currentOutstanding),
        status: 'active',
      })
      .returning();

    const instValues = schedule.map((row) => {
      const isPaid = row.installmentNumber <= spec.paidCount;
      const isOverdue = !isPaid && row.dueDate < today;
      return {
        userId,
        loanId: createdLoan.id,
        installmentNumber: row.installmentNumber,
        dueDate: row.dueDate,
        emiAmount: toDecimalString(row.emiAmount),
        principalComponent: toDecimalString(row.principalComponent),
        interestComponent: toDecimalString(row.interestComponent),
        remainingPrincipal: toDecimalString(row.remainingPrincipal),
        status: isPaid ? 'paid' : isOverdue ? 'overdue' : 'pending',
        paidDate: isPaid ? row.dueDate : null,
      };
    });

    const insertedInsts = await db.insert(emiInstallments).values(instValues).returning();

    const paymentHistory = insertedInsts
      .filter((inst) => inst.status === 'paid')
      .map((inst) => ({
        userId,
        loanId: createdLoan.id,
        installmentId: inst.id,
        amount: inst.emiAmount,
        paidDate: inst.paidDate || inst.dueDate,
        paymentMethod: 'Auto-Debit',
        paymentType: 'emi',
        notes: `Installment #${inst.installmentNumber} recorded`,
      }));

    if (paymentHistory.length > 0) {
      await db.insert(emiPayments).values(paymentHistory);
    }
  }

  // Utility & recurring bills
  await db.insert(bills).values([
    {
      userId,
      title: 'BESCOM Electricity Bill',
      category: 'Electricity',
      amount: '2450.00',
      dueDate: addDaysISO(today, 5),
      isRecurring: true,
      recurrence: 'monthly',
      status: 'upcoming',
      paymentMethod: 'UPI',
      notes: 'Account #BLR-88219',
    },
    {
      userId,
      title: 'ACT Fibernet Gigabit Broadband',
      category: 'Internet',
      amount: '1299.00',
      dueDate: addDaysISO(today, 8),
      isRecurring: true,
      recurrence: 'monthly',
      status: 'upcoming',
      paymentMethod: 'UPI',
      notes: 'Home broadband connection',
    },
    {
      userId,
      title: 'Apartment Maintenance & Water',
      category: 'Water',
      amount: '3500.00',
      dueDate: addDaysISO(today, 11),
      isRecurring: true,
      recurrence: 'monthly',
      status: 'upcoming',
      paymentMethod: 'Bank Transfer',
      notes: 'RWA monthly society dues',
    },
    {
      userId,
      title: 'HDFC Infinia Statement',
      category: 'Credit Card',
      amount: '16800.00',
      dueDate: addDaysISO(today, 14),
      isRecurring: true,
      recurrence: 'monthly',
      status: 'upcoming',
      paymentMethod: 'Net Banking',
      notes: 'Full statement balance auto-reminder',
    },
    {
      userId,
      title: 'Residential Apartment Rent',
      category: 'Rent',
      amount: '28000.00',
      dueDate: addDaysISO(today, -2),
      isRecurring: true,
      recurrence: 'monthly',
      status: 'paid',
      paidDate: addDaysISO(today, -2),
      paymentMethod: 'Bank Transfer',
      notes: 'Settled on time',
    },
  ]);

  // Savings Goals & Contributions
  const insertedGoals = await db
    .insert(savingsGoals)
    .values([
      {
        userId,
        name: 'Six-Month Emergency Fund',
        targetAmount: '450000.00',
        currentAmount: '315000.00',
        targetDate: addMonthsISO(today, 8),
        description: 'Liquid reserve in high-yield sweep deposit',
        status: 'active',
      },
      {
        userId,
        name: 'Workstation & MacBook Pro',
        targetAmount: '220000.00',
        currentAmount: '148000.00',
        targetDate: addMonthsISO(today, 5),
        description: 'Hardware upgrade for consulting work',
        status: 'active',
      },
      {
        userId,
        name: 'Kyoto Autumn Family Travel',
        targetAmount: '300000.00',
        currentAmount: '112000.00',
        targetDate: addMonthsISO(today, 11),
        description: 'Flights, ryokan stays, and rail passes',
        status: 'active',
      },
      {
        userId,
        name: 'Higher Education Reserve',
        targetAmount: '500000.00',
        currentAmount: '185000.00',
        targetDate: addMonthsISO(today, 18),
        description: 'Long-term tuition & executive certification corpus',
        status: 'active',
      },
    ])
    .returning();

  const contribRows: Array<typeof savingsContributions.$inferInsert> = [];
  for (let i = 0; i < insertedGoals.length; i++) {
    const g = insertedGoals[i];
    const amt = i === 0 ? 25000 : i === 1 ? 15000 : 12000;
    contribRows.push(
      {
        userId,
        goalId: g.id,
        amount: toDecimalString(amt),
        contributionDate: addMonthsISO(today, -2, 5),
        paymentMethod: 'Bank Transfer',
        notes: 'Scheduled monthly reserve transfer',
      },
      {
        userId,
        goalId: g.id,
        amount: toDecimalString(amt + 2500),
        contributionDate: addMonthsISO(today, -1, 5),
        paymentMethod: 'Bank Transfer',
        notes: 'Monthly savings allocation',
      },
      {
        userId,
        goalId: g.id,
        amount: toDecimalString(amt + 4000),
        contributionDate: addDaysISO(today, -4),
        paymentMethod: 'Bank Transfer',
        notes: 'Current month savings deposit',
      }
    );
  }
  await db.insert(savingsContributions).values(contribRows);

  // Custom Financial Reminder
  await db
    .insert(financialReminders)
    .values({
      userId,
      title: 'Advance Tax Quarterly Installment',
      sourceType: 'custom',
      amount: '15000.00',
      dueDate: addDaysISO(today, 10),
      status: 'upcoming',
      notes: 'Review freelance tax liability before due date',
      dedupeKey: `custom:advance-tax:${currentMonth}`,
    })
    .onConflictDoNothing();

  // Welcome notification
  await db
    .insert(notifications)
    .values({
      userId,
      type: 'goal_milestone',
      title: 'Emergency Fund crossed 70%',
      message: 'Your Six-Month Emergency Fund reached ₹3,15,000 of its ₹4,50,000 target.',
      dedupeKey: `goal:milestone:demo:${insertedGoals[0].id}`,
      isRead: false,
    })
    .onConflictDoNothing();
}
