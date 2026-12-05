export type NavSection =
  | 'dashboard'
  | 'transactions'
  | 'income'
  | 'expenses'
  | 'budgets'
  | 'subscriptions'
  | 'loans'
  | 'bills'
  | 'calendar'
  | 'goals'
  | 'health'
  | 'analytics'
  | 'reports'
  | 'notifications'
  | 'settings';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  isDemo: boolean;
  hasPassword: boolean;
  notifyEmi: boolean;
  notifySubscriptions: boolean;
  notifyBudgets: boolean;
  notifyBills: boolean;
  notifyGoals: boolean;
  createdAt: string;
}

export interface CategoryRecord {
  id: number;
  name: string;
  type: 'income' | 'expense';
  isCustom: boolean;
}

export interface IncomeRecord {
  id: number;
  title: string;
  amount: string;
  amountNum: number;
  category: string;
  dateReceived: string;
  paymentMethod: string;
  description: string;
}

export interface ExpenseRecord {
  id: number;
  title: string;
  amount: string;
  amountNum: number;
  category: string;
  date: string;
  paymentMethod: string;
  notes: string;
}

export interface BudgetStatus {
  id: number;
  name: string;
  category: string;
  period: 'weekly' | 'monthly';
  limitAmount: string;
  limitAmountNum: number;
  month: string;
  alertThreshold: number;
  spent: number;
  remaining: number;
  utilization: number;
  state: 'healthy' | 'warning' | 'exceeded';
}

export interface SubscriptionRecord {
  id: number;
  name: string;
  provider: string;
  category: string;
  amount: string;
  amountNum: number;
  billingCycle: 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
  startDate: string;
  renewalDate: string;
  paymentMethod: string;
  status: 'active' | 'paused' | 'cancelled';
  lastUsedDate: string | null;
  notes: string;
  monthlyCost: number;
  annualCost: number;
}

export interface SubscriptionPaymentRecord {
  id: number;
  subscriptionId: number;
  amount: string;
  amountNum: number;
  paidDate: string;
  paymentMethod: string;
  notes: string;
}

export interface EmiInstallmentRecord {
  id: number;
  loanId: number;
  installmentNumber: number;
  dueDate: string;
  emiAmount: string;
  emiNum: number;
  principalNum: number;
  interestNum: number;
  remainingNum: number;
  status: 'pending' | 'paid' | 'overdue';
  paidDate: string | null;
}

export interface EmiPaymentRecord {
  id: number;
  loanId: number;
  installmentId: number | null;
  amount: string;
  amountNum: number;
  paidDate: string;
  paymentMethod: string;
  paymentType: 'emi' | 'prepayment';
  notes: string;
}

export interface LoanRecord {
  id: number;
  loanName: string;
  lenderName: string;
  loanType: string;
  principalNum: number;
  rateNum: number;
  startDate: string;
  tenureMonths: number;
  emiNum: number;
  emiDueDay: number;
  outstandingNum: number;
  paidPrincipal: number;
  totalPayable: number;
  totalInterest: number;
  completionPct: number;
  paidCount: number;
  pendingCount: number;
  overdueCount: number;
  status: 'active' | 'closed';
  nextDue: EmiInstallmentRecord | null;
  installments: EmiInstallmentRecord[];
  payments: EmiPaymentRecord[];
}

export interface BillRecord {
  id: number;
  title: string;
  category: string;
  amount: string;
  amountNum: number;
  dueDate: string;
  isRecurring: boolean;
  recurrence: 'monthly' | 'quarterly' | 'yearly' | 'one-time';
  status: 'upcoming' | 'paid' | 'overdue';
  paidDate: string | null;
  paymentMethod: string;
  notes: string;
}

export interface ReminderRecord {
  id: number;
  title: string;
  sourceType: 'emi' | 'subscription' | 'bill' | 'custom';
  sourceId: number | null;
  amount: string;
  amountNum: number;
  dueDate: string;
  status: 'upcoming' | 'completed' | 'overdue';
  notes: string;
}

export interface SavingsContributionRecord {
  id: number;
  goalId: number;
  amountNum: number;
  contributionDate: string;
  paymentMethod: string;
  notes: string;
}

export interface SavingsGoalRecord {
  id: number;
  name: string;
  targetNum: number;
  currentNum: number;
  remaining: number;
  progressPct: number;
  monthsRemaining: number;
  requiredMonthlySavings: number;
  targetDate: string;
  description: string;
  status: 'active' | 'completed';
  contributions: SavingsContributionRecord[];
}

export interface NotificationRecord {
  id: number;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface FinancialOverview {
  summary: {
    monthlyIncome: number;
    prevMonthlyIncome: number;
    monthlyExpenses: number;
    prevMonthlyExpenses: number;
    availableBalance: number;
    totalSavings: number;
    monthlyEmiCommitments: number;
    monthlySubscriptionCommitments: number;
    annualSubscriptionCommitments: number;
    outstandingLoanBalance: number;
    upcomingPaymentsTotal: number;
    upcomingPaymentsCount: number;
    unreadNotificationsCount: number;
  };
  charts: {
    monthlySeries: Array<{
      month: string;
      label: string;
      income: number;
      expenses: number;
      emiPaid: number;
      savingsContributions: number;
      netCashflow: number;
    }>;
    expenseByCategory: Array<{ category: string; amount: number }>;
    loanProgress: Array<{
      id: number;
      loanName: string;
      lenderName: string;
      loanType: string;
      principal: number;
      outstanding: number;
      paidPrincipal: number;
      emiAmount: number;
      completionPct: number;
      status: string;
    }>;
  };
  recentTransactions: Array<{
    id: string;
    rawId: number;
    type: 'income' | 'expense';
    title: string;
    category: string;
    date: string;
    amount: number;
    paymentMethod: string;
    notes: string;
  }>;
  upcomingPayments: Array<{
    id: string;
    sourceId: number;
    sourceType: 'emi' | 'subscription' | 'bill' | 'custom';
    title: string;
    category: string;
    amount: number;
    dueDate: string;
    status: 'upcoming' | 'overdue' | 'paid';
  }>;
  budgetStatuses: BudgetStatus[];
  insights: Array<{
    id: string;
    severity: 'info' | 'positive' | 'warning' | 'alert';
    title: string;
    detail: string;
    metric?: string;
  }>;
  financialHealth: {
    score: number;
    breakdown: Array<{
      key: string;
      label: string;
      score: number;
      maxScore: number;
      explanation: string;
    }>;
    history: Array<{ month: string; label: string; score: number }>;
    recommendations: string[];
    disclaimer: string;
  };
  subscriptionLeakAnalysis: Array<{
    id: number;
    name: string;
    provider: string;
    category: string;
    billingCycle: string;
    amount: number;
    monthlyCost: number;
    annualCost: number;
    lastUsedDate: string | null;
    daysSinceLastUsed: number | null;
    similarCategoryCount: number;
    flagLevel: 'review' | 'unverified' | 'overlap' | 'healthy';
    reasons: string[];
  }>;
}
