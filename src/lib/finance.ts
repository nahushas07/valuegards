// Decimal-safe financial math, Indian currency formatting, and reducing-balance EMI engine

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';
export type DateFormatPref = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';

export const CURRENCY_CONFIG: Record<
  CurrencyCode,
  { symbol: string; locale: string; label: string }
> = {
  INR: { symbol: '₹', locale: 'en-IN', label: 'Indian Rupee (₹)' },
  USD: { symbol: '$', locale: 'en-US', label: 'US Dollar ($)' },
  EUR: { symbol: '€', locale: 'de-DE', label: 'Euro (€)' },
  GBP: { symbol: '£', locale: 'en-GB', label: 'British Pound (£)' },
};

export const DEFAULT_INCOME_CATEGORIES = [
  'Salary',
  'Freelancing',
  'Business',
  'Investment Returns',
  'Part-time Work',
  'Other Income',
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Food',
  'Transportation',
  'Shopping',
  'Education',
  'Healthcare',
  'Entertainment',
  'Rent',
  'Utilities',
  'Travel',
  'Personal',
  'Other',
];

export const PAYMENT_METHODS = [
  'UPI',
  'Bank Transfer',
  'Debit Card',
  'Credit Card',
  'Cash',
  'Net Banking',
  'Auto-Debit',
];

export const LOAN_TYPES = [
  'Personal',
  'Home',
  'Education',
  'Vehicle',
  'Gold',
  'Other',
];

export const BILL_CATEGORIES = [
  'Electricity',
  'Water',
  'Internet',
  'Rent',
  'Credit Card',
  'Insurance',
  'Mobile',
  'Gas',
  'Other',
];

export const SUBSCRIPTION_CATEGORIES = [
  'Streaming',
  'Music',
  'Shopping',
  'Cloud Storage',
  'Internet',
  'Software',
  'Fitness',
  'News & Reading',
  'Other',
];

/** Convert a numeric string or number to integer minor units (paise/cents) */
export function toMinor(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

/** Convert integer minor units back to exact 2-decimal number */
export function fromMinor(minor: number): number {
  return Math.round(minor) / 100;
}

/** Convert any numeric input into a clean 2-decimal string for PostgreSQL numeric columns */
export function toDecimalString(value: string | number): string {
  return fromMinor(toMinor(value)).toFixed(2);
}

/** Sum an array of monetary values safely via integer minor units */
export function sumMoney(values: Array<string | number | null | undefined>): number {
  let totalMinor = 0;
  for (const v of values) {
    totalMinor += toMinor(v);
  }
  return fromMinor(totalMinor);
}

/** Format currency using Indian numbering (₹1,25,000) or selected currency */
export function formatCurrency(
  amount: string | number | null | undefined,
  currency: string = 'INR',
  showDecimals: boolean = false
): string {
  const code = (currency in CURRENCY_CONFIG ? currency : 'INR') as CurrencyCode;
  const cfg = CURRENCY_CONFIG[code];
  const val = fromMinor(toMinor(amount));
  const absFormatted = new Intl.NumberFormat(cfg.locale, {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(Math.abs(val));
  return `${val < 0 ? '-' : ''}${cfg.symbol}${absFormatted}`;
}

export function formatDateDisplay(isoDate: string | null | undefined, format: string = 'DD/MM/YYYY'): string {
  if (!isoDate) return '—';
  const match = isoDate.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  if (format === 'MM/DD/YYYY') return `${m}/${d}/${y}`;
  if (format === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
  return `${d}/${m}/${y}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(): string {
  return getTodayISO().slice(0, 7);
}

export function addMonthsISO(isoDate: string, monthsToAdd: number, targetDay?: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + monthsToAdd, 1));
  const lastDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  const desiredDay = targetDay ?? d;
  const clampedDay = Math.min(Math.max(1, desiredDay), lastDay);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function addDaysISO(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenISO(fromISO: string, toISO: string): number {
  const a = Date.parse(fromISO.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(toISO.slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

export function monthlyEquivalent(amount: string | number, billingCycle: string): number {
  const val = fromMinor(toMinor(amount));
  switch (billingCycle) {
    case 'weekly':
      return fromMinor(Math.round((val * 52 * 100) / 12));
    case 'quarterly':
      return fromMinor(Math.round((val * 100) / 3));
    case 'half-yearly':
      return fromMinor(Math.round((val * 100) / 6));
    case 'yearly':
      return fromMinor(Math.round((val * 100) / 12));
    case 'monthly':
    default:
      return val;
  }
}

export function annualEquivalent(amount: string | number, billingCycle: string): number {
  const val = fromMinor(toMinor(amount));
  switch (billingCycle) {
    case 'weekly':
      return fromMinor(Math.round(val * 52 * 100));
    case 'quarterly':
      return fromMinor(Math.round(val * 4 * 100));
    case 'half-yearly':
      return fromMinor(Math.round(val * 2 * 100));
    case 'yearly':
      return val;
    case 'monthly':
    default:
      return fromMinor(Math.round(val * 12 * 100));
  }
}

export function nextBillingDate(currentDate: string, billingCycle: string): string {
  switch (billingCycle) {
    case 'weekly':
      return addDaysISO(currentDate, 7);
    case 'quarterly':
      return addMonthsISO(currentDate, 3);
    case 'half-yearly':
      return addMonthsISO(currentDate, 6);
    case 'yearly':
      return addMonthsISO(currentDate, 12);
    case 'monthly':
    default:
      return addMonthsISO(currentDate, 1);
  }
}

export interface EmiScheduleRow {
  installmentNumber: number;
  dueDate: string;
  emiAmount: number;
  principalComponent: number;
  interestComponent: number;
  remainingPrincipal: number;
}

/**
 * Standard reducing-balance EMI formula:
 * EMI = P * r * (1+r)^n / ((1+r)^n - 1)
 */
export function calculateReducingBalanceEmi(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number
): {
  emi: number;
  totalPayable: number;
  totalInterest: number;
} {
  if (principal <= 0 || tenureMonths <= 0) {
    return { emi: 0, totalPayable: 0, totalInterest: 0 };
  }
  const r = annualInterestRate / 12 / 100;
  let emi: number;
  if (r === 0) {
    emi = principal / tenureMonths;
  } else {
    const factor = Math.pow(1 + r, tenureMonths);
    emi = (principal * r * factor) / (factor - 1);
  }
  const emiRounded = fromMinor(Math.round(emi * 100));
  const totalPayable = fromMinor(Math.round(emiRounded * tenureMonths * 100));
  const totalInterest = Math.max(0, fromMinor(toMinor(totalPayable) - toMinor(principal)));
  return { emi: emiRounded, totalPayable, totalInterest };
}

export function generateRepaymentSchedule(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number,
  startDate: string,
  emiDueDay: number
): EmiScheduleRow[] {
  const { emi } = calculateReducingBalanceEmi(principal, annualInterestRate, tenureMonths);
  const r = annualInterestRate / 12 / 100;
  let remainingMinor = toMinor(principal);
  const emiMinor = toMinor(emi);
  const rows: EmiScheduleRow[] = [];

  for (let i = 1; i <= tenureMonths; i++) {
    const interestMinor = Math.round((remainingMinor * r));
    let principalMinor = emiMinor - interestMinor;
    let actualEmiMinor = emiMinor;

    if (i === tenureMonths || principalMinor >= remainingMinor) {
      principalMinor = remainingMinor;
      actualEmiMinor = principalMinor + interestMinor;
    }

    remainingMinor = Math.max(0, remainingMinor - principalMinor);
    const dueDate = addMonthsISO(startDate, i, emiDueDay);

    rows.push({
      installmentNumber: i,
      dueDate,
      emiAmount: fromMinor(actualEmiMinor),
      principalComponent: fromMinor(principalMinor),
      interestComponent: fromMinor(interestMinor),
      remainingPrincipal: fromMinor(remainingMinor),
    });

    if (remainingMinor === 0) break;
  }

  return rows;
}

/** Simulate additional monthly or lump-sum repayment (pure estimate, never mutates DB) */
export function simulateAdditionalRepayment(params: {
  outstandingPrincipal: number;
  annualInterestRate: number;
  currentEmi: number;
  extraMonthlyPayment: number;
  lumpSumPayment: number;
  startDate: string;
  emiDueDay: number;
}): {
  baselineMonths: number;
  revisedMonths: number;
  monthsSaved: number;
  baselineInterest: number;
  revisedInterest: number;
  interestSaved: number;
  revisedSchedule: EmiScheduleRow[];
} {
  const {
    outstandingPrincipal,
    annualInterestRate,
    currentEmi,
    extraMonthlyPayment,
    lumpSumPayment,
    startDate,
    emiDueDay,
  } = params;

  const r = annualInterestRate / 12 / 100;

  const runLoop = (startBalance: number, monthlyPayment: number) => {
    let balMinor = Math.max(0, toMinor(startBalance));
    let totalInterestMinor = 0;
    const schedule: EmiScheduleRow[] = [];
    let month = 0;
    const maxMonths = 600;

    while (balMinor > 0 && month < maxMonths) {
      month++;
      const interestMinor = Math.round(balMinor * r);
      const payMinor = toMinor(monthlyPayment);
      if (payMinor <= interestMinor && balMinor > 0) {
        // Payment cannot cover interest; abort safely
        break;
      }
      let principalMinor = payMinor - interestMinor;
      let actualPayMinor = payMinor;
      if (principalMinor >= balMinor) {
        principalMinor = balMinor;
        actualPayMinor = principalMinor + interestMinor;
      }
      balMinor = Math.max(0, balMinor - principalMinor);
      totalInterestMinor += interestMinor;
      schedule.push({
        installmentNumber: month,
        dueDate: addMonthsISO(startDate, month, emiDueDay),
        emiAmount: fromMinor(actualPayMinor),
        principalComponent: fromMinor(principalMinor),
        interestComponent: fromMinor(interestMinor),
        remainingPrincipal: fromMinor(balMinor),
      });
    }

    return {
      months: schedule.length,
      totalInterest: fromMinor(totalInterestMinor),
      schedule,
    };
  };

  const baseline = runLoop(outstandingPrincipal, currentEmi);
  const reducedStart = Math.max(0, fromMinor(toMinor(outstandingPrincipal) - toMinor(lumpSumPayment)));
  const revised = runLoop(reducedStart, currentEmi + Math.max(0, extraMonthlyPayment));

  return {
    baselineMonths: baseline.months,
    revisedMonths: revised.months,
    monthsSaved: Math.max(0, baseline.months - revised.months),
    baselineInterest: baseline.totalInterest,
    revisedInterest: revised.totalInterest,
    interestSaved: Math.max(0, fromMinor(toMinor(baseline.totalInterest) - toMinor(revised.totalInterest))),
    revisedSchedule: revised.schedule,
  };
}
