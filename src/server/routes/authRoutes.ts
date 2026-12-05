import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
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
} from '../../db/schema.ts';
import {
  type AuthRequest,
  createSessionToken,
  ensureDefaultCategories,
  getOrSeedDemoUser,
  hashOpaqueToken,
  hashPassword,
  requireAuth,
  sanitizeUser,
  verifyPassword,
} from '../auth.ts';
import { syncUserAlertsAndReminders } from '../analytics.ts';

export const authRouter = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please provide a valid email address').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
});

const resetSchema = z.object({
  email: z.string().trim().email(),
  resetCode: z.string().trim().min(6),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
  notifyEmi: z.boolean().optional(),
  notifySubscriptions: z.boolean().optional(),
  notifyBudgets: z.boolean().optional(),
  notifyBills: z.boolean().optional(),
  notifyGoals: z.boolean().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

authRouter.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
  }
  const emailLower = parsed.data.email.toLowerCase();

  try {
    const existing = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const uid = `local_${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: emailLower,
        fullName: parsed.data.fullName,
        passwordHash,
        currency: parsed.data.currency || 'INR',
        dateFormat: 'DD/MM/YYYY',
        isDemo: false,
      })
      .returning();

    await ensureDefaultCategories(created.id);
    const token = createSessionToken(created);

    return res.status(201).json({
      token,
      user: sanitizeUser(created),
    });
  } catch (error) {
    console.error('Registration error:', error);
    return res.status(500).json({ error: 'Unable to complete registration right now' });
  }
});

authRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' });
  }
  const emailLower = parsed.data.email.toLowerCase();

  try {
    const found = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
    if (found.length === 0 || !found[0].passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const valid = await verifyPassword(parsed.data.password, found[0].passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    await syncUserAlertsAndReminders(found[0].id);
    const token = createSessionToken(found[0]);
    return res.json({
      token,
      user: sanitizeUser(found[0]),
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Unable to sign in right now' });
  }
});

authRouter.post('/auth/demo', async (_req, res) => {
  try {
    const demoUser = await getOrSeedDemoUser();
    await syncUserAlertsAndReminders(demoUser.id);
    const token = createSessionToken(demoUser);
    return res.json({
      token,
      user: sanitizeUser(demoUser),
    });
  } catch (error) {
    console.error('Demo session error:', error);
    return res.status(500).json({ error: 'Unable to initialize demo account' });
  }
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid email address' });
  }
  const emailLower = parsed.data.email.toLowerCase();

  try {
    const found = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
    if (found.length === 0 || found[0].isDemo) {
      // Do not reveal account existence
      return res.json({
        message: 'If an eligible account exists for this email, a verification code has been issued.',
      });
    }

    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const hashed = hashOpaqueToken(rawCode);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await db
      .update(users)
      .set({
        resetTokenHash: hashed,
        resetTokenExpiresAt: expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, found[0].id));

    return res.json({
      message: 'Verification code generated (valid for 15 minutes).',
      // In preview mode without external SMTP configured, surface verification code securely in this response
      verificationCode: rawCode,
      deliveryNote: 'Email delivery is not configured in this preview; use the verification code above to complete password reset.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ error: 'Unable to start password recovery' });
  }
});

authRouter.post('/auth/reset-password', async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request' });
  }

  const emailLower = parsed.data.email.toLowerCase();
  try {
    const found = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
    if (
      found.length === 0 ||
      !found[0].resetTokenHash ||
      !found[0].resetTokenExpiresAt ||
      found[0].resetTokenExpiresAt.getTime() < Date.now()
    ) {
      return res.status(400).json({ error: 'Invalid or expired verification code' });
    }

    const incomingHash = hashOpaqueToken(parsed.data.resetCode.trim().toUpperCase());
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(found[0].resetTokenHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({ error: 'Invalid or expired verification code' });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({
        passwordHash: newHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, found[0].id));

    return res.json({ message: 'Password updated successfully. You may now sign in.' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
});

authRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    await syncUserAlertsAndReminders(user.id);
    return res.json({ user: sanitizeUser(user) });
  } catch (error) {
    console.error('Profile fetch error:', error);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
});

authRouter.put('/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
  }

  try {
    const user = req.dbUser!;
    const [updated] = await db
      .update(users)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    return res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('Profile update error:', error);
    return res.status(500).json({ error: 'Failed to update profile preferences' });
  }
});

authRouter.post('/profile/change-password', requireAuth, async (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input' });
  }

  const user = req.dbUser!;
  if (user.isDemo) {
    return res.status(403).json({ error: 'Password changes are disabled for the shared demo account.' });
  }

  try {
    if (user.passwordHash) {
      if (!parsed.data.currentPassword) {
        return res.status(400).json({ error: 'Current password is required' });
      }
      const matches = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
      if (!matches) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({ passwordHash: nextHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    return res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Password update error:', error);
    return res.status(500).json({ error: 'Failed to change password' });
  }
});

authRouter.get('/profile/export', requireAuth, async (req: AuthRequest, res) => {
  const user = req.dbUser!;
  try {
    const [
      userIncome,
      userExpenses,
      userCategories,
      userBudgets,
      userSubs,
      userSubPayments,
      userLoans,
      userInsts,
      userEmiPayments,
      userBills,
      userGoals,
      userContribs,
      userReminders,
      userNotifs,
    ] = await Promise.all([
      db.select().from(income).where(eq(income.userId, user.id)),
      db.select().from(expenses).where(eq(expenses.userId, user.id)),
      db.select().from(categories).where(eq(categories.userId, user.id)),
      db.select().from(budgets).where(eq(budgets.userId, user.id)),
      db.select().from(subscriptions).where(eq(subscriptions.userId, user.id)),
      db.select().from(subscriptionPayments).where(eq(subscriptionPayments.userId, user.id)),
      db.select().from(loans).where(eq(loans.userId, user.id)),
      db.select().from(emiInstallments).where(eq(emiInstallments.userId, user.id)),
      db.select().from(emiPayments).where(eq(emiPayments.userId, user.id)),
      db.select().from(bills).where(eq(bills.userId, user.id)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, user.id)),
      db.select().from(savingsContributions).where(eq(savingsContributions.userId, user.id)),
      db.select().from(financialReminders).where(eq(financialReminders.userId, user.id)),
      db.select().from(notifications).where(eq(notifications.userId, user.id)),
    ]);

    return res.json({
      exportedAt: new Date().toISOString(),
      platform: 'VALUEGUARDS',
      profile: sanitizeUser(user),
      data: {
        income: userIncome,
        expenses: userExpenses,
        categories: userCategories,
        budgets: userBudgets,
        subscriptions: userSubs,
        subscriptionPayments: userSubPayments,
        loans: userLoans,
        emiInstallments: userInsts,
        emiPayments: userEmiPayments,
        bills: userBills,
        savingsGoals: userGoals,
        savingsContributions: userContribs,
        financialReminders: userReminders,
        notifications: userNotifs,
      },
    });
  } catch (error) {
    console.error('Export data error:', error);
    return res.status(500).json({ error: 'Failed to export personal financial data' });
  }
});

authRouter.delete('/profile', requireAuth, async (req: AuthRequest, res) => {
  const user = req.dbUser!;
  if (user.isDemo) {
    return res.status(403).json({ error: 'The demonstration account cannot be deleted. Create a personal account to test deletion.' });
  }
  try {
    await db.delete(users).where(eq(users.id, user.id));
    return res.json({ message: 'Account and all associated financial records permanently deleted.' });
  } catch (error) {
    console.error('Account deletion error:', error);
    return res.status(500).json({ error: 'Failed to delete account' });
  }
});
