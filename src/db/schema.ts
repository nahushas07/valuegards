import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash'),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    currency: text('currency').notNull().default('INR'),
    dateFormat: text('date_format').notNull().default('DD/MM/YYYY'),
    isDemo: boolean('is_demo').notNull().default(false),
    notifyEmi: boolean('notify_emi').notNull().default(true),
    notifySubscriptions: boolean('notify_subscriptions').notNull().default(true),
    notifyBudgets: boolean('notify_budgets').notNull().default(true),
    notifyBills: boolean('notify_bills').notNull().default(true),
    notifyGoals: boolean('notify_goals').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

// 2. Income
export const income = pgTable(
  'income',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    category: text('category').notNull(),
    dateReceived: text('date_received').notNull(),
    paymentMethod: text('payment_method').notNull().default('Bank Transfer'),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('income_user_date_idx').on(table.userId, table.dateReceived),
    index('income_user_category_idx').on(table.userId, table.category),
  ]
);

// 3. Expenses
export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    category: text('category').notNull(),
    date: text('date').notNull(),
    paymentMethod: text('payment_method').notNull().default('UPI'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('expenses_user_date_idx').on(table.userId, table.date),
    index('expenses_user_category_idx').on(table.userId, table.category),
  ]
);

// 4. Categories
export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(), // 'income' | 'expense'
    isCustom: boolean('is_custom').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('categories_user_name_type_uidx').on(table.userId, table.name, table.type),
  ]
);

// 5. Budgets
export const budgets = pgTable(
  'budgets',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(), // 'All' or specific expense category
    period: text('period').notNull().default('monthly'), // 'weekly' | 'monthly'
    limitAmount: numeric('limit_amount', { precision: 14, scale: 2 }).notNull(),
    month: text('month').notNull(), // YYYY-MM
    alertThreshold: integer('alert_threshold').notNull().default(80),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('budgets_user_month_idx').on(table.userId, table.month)]
);

// 6. Subscriptions
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    provider: text('provider').notNull(),
    category: text('category').notNull().default('Entertainment'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'), // weekly | monthly | quarterly | half-yearly | yearly
    startDate: text('start_date').notNull(),
    renewalDate: text('renewal_date').notNull(),
    paymentMethod: text('payment_method').notNull().default('Card'),
    status: text('status').notNull().default('active'), // active | paused | cancelled
    lastUsedDate: text('last_used_date'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscriptions_user_status_idx').on(table.userId, table.status),
    index('subscriptions_user_renewal_idx').on(table.userId, table.renewalDate),
  ]
);

// 7. Subscription Payments
export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id')
      .references(() => subscriptions.id, { onDelete: 'cascade' })
      .notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    paidDate: text('paid_date').notNull(),
    paymentMethod: text('payment_method').notNull().default('Card'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('sub_payments_user_sub_idx').on(table.userId, table.subscriptionId)]
);

// 8. Loans
export const loans = pgTable(
  'loans',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    loanName: text('loan_name').notNull(),
    lenderName: text('lender_name').notNull(),
    loanType: text('loan_type').notNull().default('Personal'),
    principalAmount: numeric('principal_amount', { precision: 14, scale: 2 }).notNull(),
    annualInterestRate: numeric('annual_interest_rate', { precision: 6, scale: 3 }).notNull(),
    startDate: text('start_date').notNull(),
    tenureMonths: integer('tenure_months').notNull(),
    emiAmount: numeric('emi_amount', { precision: 14, scale: 2 }).notNull(),
    emiDueDay: integer('emi_due_day').notNull().default(5),
    outstandingPrincipal: numeric('outstanding_principal', { precision: 14, scale: 2 }).notNull(),
    status: text('status').notNull().default('active'), // active | closed
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('loans_user_status_idx').on(table.userId, table.status)]
);

// 9. EMI Installments
export const emiInstallments = pgTable(
  'emi_installments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    loanId: integer('loan_id')
      .references(() => loans.id, { onDelete: 'cascade' })
      .notNull(),
    installmentNumber: integer('installment_number').notNull(),
    dueDate: text('due_date').notNull(),
    emiAmount: numeric('emi_amount', { precision: 14, scale: 2 }).notNull(),
    principalComponent: numeric('principal_component', { precision: 14, scale: 2 }).notNull(),
    interestComponent: numeric('interest_component', { precision: 14, scale: 2 }).notNull(),
    remainingPrincipal: numeric('remaining_principal', { precision: 14, scale: 2 }).notNull(),
    status: text('status').notNull().default('pending'), // pending | paid | overdue
    paidDate: text('paid_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('emi_inst_loan_num_uidx').on(table.loanId, table.installmentNumber),
    index('emi_inst_user_due_idx').on(table.userId, table.dueDate),
  ]
);

// 10. EMI Payments
export const emiPayments = pgTable(
  'emi_payments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    loanId: integer('loan_id')
      .references(() => loans.id, { onDelete: 'cascade' })
      .notNull(),
    installmentId: integer('installment_id').references(() => emiInstallments.id, {
      onDelete: 'set null',
    }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    paidDate: text('paid_date').notNull(),
    paymentMethod: text('payment_method').notNull().default('Bank Transfer'),
    paymentType: text('payment_type').notNull().default('emi'), // emi | prepayment
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('emi_payments_user_loan_idx').on(table.userId, table.loanId)]
);

// 11. Bills
export const bills = pgTable(
  'bills',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('Electricity'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    dueDate: text('due_date').notNull(),
    isRecurring: boolean('is_recurring').notNull().default(true),
    recurrence: text('recurrence').notNull().default('monthly'), // monthly | quarterly | yearly | one-time
    status: text('status').notNull().default('upcoming'), // upcoming | paid | overdue
    paidDate: text('paid_date'),
    paymentMethod: text('payment_method').notNull().default('UPI'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('bills_user_due_idx').on(table.userId, table.dueDate)]
);

// 12. Savings Goals
export const savingsGoals = pgTable(
  'savings_goals',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    targetAmount: numeric('target_amount', { precision: 14, scale: 2 }).notNull(),
    currentAmount: numeric('current_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    targetDate: text('target_date').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('active'), // active | completed
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('goals_user_status_idx').on(table.userId, table.status)]
);

// 13. Savings Contributions
export const savingsContributions = pgTable(
  'savings_contributions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    goalId: integer('goal_id')
      .references(() => savingsGoals.id, { onDelete: 'cascade' })
      .notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    contributionDate: text('contribution_date').notNull(),
    paymentMethod: text('payment_method').notNull().default('Bank Transfer'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('savings_contrib_user_goal_idx').on(table.userId, table.goalId)]
);

// 14. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // upcoming_emi | overdue_emi | subscription_renewal | budget_warning | bill_due | goal_milestone
    title: text('title').notNull(),
    message: text('message').notNull(),
    dedupeKey: text('dedupe_key'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notifications_user_dedupe_uidx').on(table.userId, table.dedupeKey),
    index('notifications_user_read_idx').on(table.userId, table.isRead),
  ]
);

// 15. Financial Reminders
export const financialReminders = pgTable(
  'financial_reminders',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    sourceType: text('source_type').notNull().default('custom'), // emi | subscription | bill | custom
    sourceId: integer('source_id'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    dueDate: text('due_date').notNull(),
    status: text('status').notNull().default('upcoming'), // upcoming | completed | overdue
    notes: text('notes').notNull().default(''),
    dedupeKey: text('dedupe_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reminders_user_dedupe_uidx').on(table.userId, table.dedupeKey),
    index('reminders_user_due_idx').on(table.userId, table.dueDate),
  ]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  income: many(income),
  expenses: many(expenses),
  categories: many(categories),
  budgets: many(budgets),
  subscriptions: many(subscriptions),
  subscriptionPayments: many(subscriptionPayments),
  loans: many(loans),
  emiInstallments: many(emiInstallments),
  emiPayments: many(emiPayments),
  bills: many(bills),
  savingsGoals: many(savingsGoals),
  savingsContributions: many(savingsContributions),
  notifications: many(notifications),
  financialReminders: many(financialReminders),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one, many }) => ({
  user: one(users, { fields: [subscriptions.userId], references: [users.id] }),
  payments: many(subscriptionPayments),
}));

export const subscriptionPaymentsRelations = relations(subscriptionPayments, ({ one }) => ({
  subscription: one(subscriptions, {
    fields: [subscriptionPayments.subscriptionId],
    references: [subscriptions.id],
  }),
}));

export const loansRelations = relations(loans, ({ one, many }) => ({
  user: one(users, { fields: [loans.userId], references: [users.id] }),
  installments: many(emiInstallments),
  payments: many(emiPayments),
}));

export const emiInstallmentsRelations = relations(emiInstallments, ({ one }) => ({
  loan: one(loans, { fields: [emiInstallments.loanId], references: [loans.id] }),
}));

export const emiPaymentsRelations = relations(emiPayments, ({ one }) => ({
  loan: one(loans, { fields: [emiPayments.loanId], references: [loans.id] }),
  installment: one(emiInstallments, {
    fields: [emiPayments.installmentId],
    references: [emiInstallments.id],
  }),
}));

export const savingsGoalsRelations = relations(savingsGoals, ({ one, many }) => ({
  user: one(users, { fields: [savingsGoals.userId], references: [users.id] }),
  contributions: many(savingsContributions),
}));

export const savingsContributionsRelations = relations(savingsContributions, ({ one }) => ({
  goal: one(savingsGoals, {
    fields: [savingsContributions.goalId],
    references: [savingsGoals.id],
  }),
}));
