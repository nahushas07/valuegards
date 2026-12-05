import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Plus, RefreshCw, Sparkles } from 'lucide-react';
import type { ChartConfiguration } from 'chart.js';
import { apiRequest } from '../lib/api.ts';
import { formatCurrency, formatDateDisplay } from '../lib/finance.ts';
import type { FinancialOverview, NavSection, UserProfile } from '../types/finance.ts';
import { ChartCanvas } from '../components/ChartCanvas.tsx';
import { Button, EmptyState, FeedbackBanner, SectionHeader, Surface } from '../components/UI.tsx';

interface DashboardPageProps {
  user: UserProfile;
  overview: FinancialOverview | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  overview,
  loading,
  onRefresh,
  onNavigate,
}) => {
  const [aiLoading, setAiLoading] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const cur = user.currency;
  const df = user.dateFormat;

  const handleGenerateAiSummary = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest<{ explanation: string }>('/api/insights/ai-explain', {
        method: 'POST',
        body: {},
      });
      setAiText(res.explanation);
    } catch (err: any) {
      setAiError(err?.message || 'AI explanation is temporarily unavailable.');
    } finally {
      setAiLoading(false);
    }
  };

  const incomeVsExpenseConfig = useMemo<ChartConfiguration>(() => {
    const series = overview?.charts.monthlySeries || [];
    return {
      type: 'bar',
      data: {
        labels: series.map((m) => m.label),
        datasets: [
          {
            label: 'Income',
            data: series.map((m) => m.income),
            backgroundColor: '#C6A66A',
            borderRadius: 2,
          },
          {
            label: 'Expenses',
            data: series.map((m) => m.expenses),
            backgroundColor: '#5C5D54',
            borderRadius: 2,
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
        },
      },
    };
  }, [overview, cur]);

  const spendingTrendConfig = useMemo<ChartConfiguration>(() => {
    const series = overview?.charts.monthlySeries || [];
    return {
      type: 'line',
      data: {
        labels: series.map((m) => m.label),
        datasets: [
          {
            label: 'Monthly Spending',
            data: series.map((m) => m.expenses),
            borderColor: '#D8C69E',
            backgroundColor: 'rgba(198, 166, 106, 0.12)',
            fill: true,
            tension: 0.25,
            pointRadius: 3,
            pointBackgroundColor: '#C6A66A',
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
        },
      },
    };
  }, [overview, cur]);

  const categoryDistributionConfig = useMemo<ChartConfiguration>(() => {
    const cats = (overview?.charts.expenseByCategory || []).slice(0, 7);
    const palette = ['#C6A66A', '#86A98B', '#D2A65F', '#C77C75', '#8C8B7E', '#A8946E', '#6E7A71'];
    return {
      type: 'doughnut',
      data: {
        labels: cats.map((c) => c.category),
        datasets: [
          {
            data: cats.map((c) => c.amount),
            backgroundColor: cats.map((_, idx) => palette[idx % palette.length]),
            borderColor: '#20211E',
            borderWidth: 2,
          },
        ],
      },
      options: {
        cutout: '64%',
        plugins: {
          legend: { position: 'right' },
        },
      },
    };
  }, [overview]);

  const savingsProgressionConfig = useMemo<ChartConfiguration>(() => {
    const series = overview?.charts.monthlySeries || [];
    return {
      type: 'line',
      data: {
        labels: series.map((m) => m.label),
        datasets: [
          {
            label: 'Goal Contributions',
            data: series.map((m) => m.savingsContributions),
            borderColor: '#86A98B',
            backgroundColor: 'rgba(134, 169, 139, 0.14)',
            fill: true,
            tension: 0.25,
            pointRadius: 3,
            pointBackgroundColor: '#86A98B',
          },
          {
            label: 'Net Cashflow',
            data: series.map((m) => m.netCashflow),
            borderColor: '#C6A66A',
            borderDash: [4, 4],
            fill: false,
            tension: 0.25,
            pointRadius: 2.5,
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false } },
          y: {
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
        },
      },
    };
  }, [overview, cur]);

  const loanRepaymentConfig = useMemo<ChartConfiguration>(() => {
    const loanItems = overview?.charts.loanProgress || [];
    return {
      type: 'bar',
      data: {
        labels: loanItems.map((l) => l.loanName),
        datasets: [
          {
            label: 'Paid Principal',
            data: loanItems.map((l) => l.paidPrincipal),
            backgroundColor: '#86A98B',
            borderRadius: 2,
          },
          {
            label: 'Outstanding Principal',
            data: loanItems.map((l) => l.outstanding),
            backgroundColor: '#C77C75',
            borderRadius: 2,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        scales: {
          x: {
            stacked: true,
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
          y: { stacked: true, grid: { display: false } },
        },
      },
    };
  }, [overview, cur]);

  const monthlyComparisonConfig = useMemo<ChartConfiguration>(() => {
    const series = overview?.charts.monthlySeries || [];
    return {
      type: 'bar',
      data: {
        labels: series.map((m) => m.label),
        datasets: [
          {
            label: 'Expenses',
            data: series.map((m) => m.expenses),
            backgroundColor: '#696A60',
            borderRadius: 2,
          },
          {
            label: 'EMI Paid',
            data: series.map((m) => m.emiPaid),
            backgroundColor: '#C77C75',
            borderRadius: 2,
          },
          {
            label: 'Savings Added',
            data: series.map((m) => m.savingsContributions),
            backgroundColor: '#86A98B',
            borderRadius: 2,
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
        },
      },
    };
  }, [overview, cur]);

  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <SectionHeader title="Financial Overview" subtitle="Calculating live ledger summaries..." />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 bg-[#20211E] border border-[#34352F] rounded-md animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const s = overview?.summary;
  const kpis = [
    {
      label: 'Monthly Income',
      value: formatCurrency(s?.monthlyIncome ?? 0, cur),
      sub: `Prev month: ${formatCurrency(s?.prevMonthlyIncome ?? 0, cur)}`,
      tone: 'text-[#86A98B]',
      target: 'income' as NavSection,
    },
    {
      label: 'Monthly Expenses',
      value: formatCurrency(s?.monthlyExpenses ?? 0, cur),
      sub: `Prev month: ${formatCurrency(s?.prevMonthlyExpenses ?? 0, cur)}`,
      tone: 'text-[#F3F0E8]',
      target: 'expenses' as NavSection,
    },
    {
      label: 'Available Balance',
      value: formatCurrency(s?.availableBalance ?? 0, cur),
      sub: 'Cumulative income less outflows',
      tone: (s?.availableBalance ?? 0) >= 0 ? 'text-[#D8C69E]' : 'text-[#C77C75]',
      target: 'transactions' as NavSection,
    },
    {
      label: 'Total Savings',
      value: formatCurrency(s?.totalSavings ?? 0, cur),
      sub: 'Across all active savings goals',
      tone: 'text-[#86A98B]',
      target: 'goals' as NavSection,
    },
    {
      label: 'Monthly EMI Commitments',
      value: formatCurrency(s?.monthlyEmiCommitments ?? 0, cur),
      sub: 'Active scheduled installments',
      tone: 'text-[#D2A65F]',
      target: 'loans' as NavSection,
    },
    {
      label: 'Subscription Commitments',
      value: formatCurrency(s?.monthlySubscriptionCommitments ?? 0, cur),
      sub: `Annualized: ${formatCurrency(s?.annualSubscriptionCommitments ?? 0, cur)}`,
      tone: 'text-[#F3F0E8]',
      target: 'subscriptions' as NavSection,
    },
    {
      label: 'Outstanding Loan Balance',
      value: formatCurrency(s?.outstandingLoanBalance ?? 0, cur),
      sub: 'Remaining loan principal',
      tone: 'text-[#C77C75]',
      target: 'loans' as NavSection,
    },
    {
      label: 'Upcoming Payments (30d)',
      value: formatCurrency(s?.upcomingPaymentsTotal ?? 0, cur),
      sub: `${s?.upcomingPaymentsCount ?? 0} scheduled obligations`,
      tone: 'text-[#D2A65F]',
      target: 'calendar' as NavSection,
    },
  ];

  return (
    <div className="space-y-8">
      <SectionHeader
        title="Financial Overview"
        subtitle={
          user.isDemo
            ? 'Viewing demonstration workspace populated with clearly marked sample records.'
            : 'Real-time summary calculated from your recorded financial ledger.'
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={onRefresh}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('expenses')}>
              <Plus className="w-3.5 h-3.5" />
              Record Expense
            </Button>
          </>
        }
      />

      {/* 8 KPI Financial Summary Grid */}
      <section aria-label="Financial summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigate(item.target)}
              className="text-left bg-[#20211E] border border-[#34352F] hover:border-[#C6A66A]/60 rounded-md p-5 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-[#A5A49A]">{item.label}</p>
              <p className={`mt-2.5 text-2xl font-mono tabular-nums font-semibold ${item.tone}`}>
                {item.value}
              </p>
              <p className="mt-2 text-xs text-[#77776F] font-mono tabular-nums truncate">{item.sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Primary Charts Row */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5" aria-label="Primary financial charts">
        <Surface className="xl:col-span-7 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Income vs Expenses</h2>
              <p className="text-xs text-[#77776F]">Six-month cashflow comparison</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              Full Analytics
            </button>
          </div>
          <ChartCanvas config={incomeVsExpenseConfig} height={240} ariaLabel="Income versus expenses bar chart" />
        </Surface>

        <Surface className="xl:col-span-5 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Expense Category Distribution</h2>
              <p className="text-xs text-[#77776F]">Current period breakdown</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              View Ledger
            </button>
          </div>
          {overview && overview.charts.expenseByCategory.length > 0 ? (
            <ChartCanvas
              config={categoryDistributionConfig}
              height={240}
              ariaLabel="Expense category distribution doughnut chart"
            />
          ) : (
            <EmptyState
              title="No expenses recorded yet"
              description="Category proportions appear once expense transactions are saved."
              actionLabel="Add Expense"
              onAction={() => onNavigate('expenses')}
            />
          )}
        </Surface>
      </section>

      {/* Secondary Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5" aria-label="Trend charts">
        <Surface className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Monthly Spending Trends</h2>
            <p className="text-xs text-[#77776F]">Expense trajectory across recent months</p>
          </div>
          <ChartCanvas config={spendingTrendConfig} height={220} ariaLabel="Monthly spending trend line chart" />
        </Surface>

        <Surface className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Savings Progression</h2>
            <p className="text-xs text-[#77776F]">Goal contributions and monthly net cashflow</p>
          </div>
          <ChartCanvas config={savingsProgressionConfig} height={220} ariaLabel="Savings progression chart" />
        </Surface>
      </section>

      {/* Tertiary Charts Row: Loan Repayment Progress & Monthly Financial Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5" aria-label="Loan and comparison charts">
        <Surface className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Loan Repayment Progress</h2>
              <p className="text-xs text-[#77776F]">Paid versus outstanding principal</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('loans')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              Manage Loans
            </button>
          </div>
          {overview && overview.charts.loanProgress.length > 0 ? (
            <ChartCanvas config={loanRepaymentConfig} height={210} ariaLabel="Loan repayment progress chart" />
          ) : (
            <EmptyState
              title="No active loans"
              description="Add a loan to track reducing-balance EMI amortization and payoff progress."
              actionLabel="Add Loan"
              onAction={() => onNavigate('loans')}
            />
          )}
        </Surface>

        <Surface className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Monthly Financial Comparison</h2>
            <p className="text-xs text-[#77776F]">Expenses, recorded EMI payments, and savings contributions</p>
          </div>
          <ChartCanvas config={monthlyComparisonConfig} height={210} ariaLabel="Monthly financial comparison chart" />
        </Surface>
      </section>

      {/* Insights & Optional AI Commentary */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5" aria-label="Financial insights">
        <Surface className="xl:col-span-7 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Financial Insights</h2>
              <p className="text-xs text-[#77776F]">Rule-based observations derived from your live database records</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('health')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              Health Score: {overview?.financialHealth.score ?? 0}/100
            </button>
          </div>

          <div className="divide-y divide-[#34352F]">
            {(overview?.insights || []).map((ins) => {
              const color =
                ins.severity === 'positive'
                  ? 'text-[#86A98B]'
                  : ins.severity === 'alert'
                    ? 'text-[#C77C75]'
                    : ins.severity === 'warning'
                      ? 'text-[#D2A65F]'
                      : 'text-[#D8C69E]';
              return (
                <div key={ins.id} className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-4">
                  <div>
                    <p className={`text-sm font-medium ${color}`}>{ins.title}</p>
                    <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">{ins.detail}</p>
                  </div>
                  {ins.metric && (
                    <span className="text-xs font-mono tabular-nums text-[#F3F0E8] shrink-0">
                      {ins.metric}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </Surface>

        <Surface className="xl:col-span-5 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F0E8]">Executive Summary Commentary</h2>
                <p className="text-xs text-[#77776F]">
                  Optional AI explanation generated strictly from your aggregated totals
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleGenerateAiSummary} disabled={aiLoading}>
                <Sparkles className="w-3.5 h-3.5 text-[#C6A66A]" />
                {aiLoading ? 'Analyzing...' : 'Explain Summary'}
              </Button>
            </div>

            {aiError && <FeedbackBanner type="error" message={aiError} onDismiss={() => setAiError(null)} />}

            {aiText ? (
              <div className="text-sm text-[#D8C69E]/90 leading-relaxed whitespace-pre-line bg-[#181916] border border-[#34352F] rounded p-4">
                {aiText}
              </div>
            ) : (
              <p className="text-xs text-[#A5A49A] leading-relaxed bg-[#181916] border border-[#34352F] rounded p-4">
                Request an on-demand plain-language briefing of your current income, spending categories, budget utilization, and debt load. No credentials or individual bank identifiers are transmitted.
              </p>
            )}
          </div>
          <p className="text-[11px] text-[#77776F]">
            Educational commentary only — not certified financial advice.
          </p>
        </Surface>
      </section>

      {/* Recent Transactions & Upcoming Payments */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5" aria-label="Recent activity and obligations">
        <Surface className="xl:col-span-7 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#34352F] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Recent Transactions</h2>
              <p className="text-xs text-[#77776F]">Latest recorded inflows and outflows</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              All Transactions
            </button>
          </div>
          {overview && overview.recentTransactions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                    <th className="py-3 px-5">Transaction</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Method</th>
                    <th className="py-3 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#34352F]/70 text-sm">
                  {overview.recentTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#272823]/60 transition-colors">
                      <td className="py-3 px-5 font-medium text-[#F3F0E8] max-w-[200px] truncate">
                        <span className="inline-flex items-center gap-1.5">
                          {tx.type === 'income' ? (
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#86A98B] shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 text-[#A5A49A] shrink-0" />
                          )}
                          <span className="truncate">{tx.title}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-[#A5A49A]">{tx.category}</td>
                      <td className="py-3 px-3 text-xs font-mono tabular-nums text-[#A5A49A]">
                        {formatDateDisplay(tx.date, df)}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#77776F]">{tx.paymentMethod}</td>
                      <td
                        className={`py-3 px-5 text-right font-mono tabular-nums font-medium ${
                          tx.type === 'income' ? 'text-[#86A98B]' : 'text-[#F3F0E8]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatCurrency(tx.amount, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5">
              <EmptyState
                title="No transactions yet"
                description="Start by recording your monthly income or daily expenses."
                actionLabel="Record Income"
                onAction={() => onNavigate('income')}
              />
            </div>
          )}
        </Surface>

        <Surface className="xl:col-span-5 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#34352F] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F0E8]">Upcoming Payments</h2>
              <p className="text-xs text-[#77776F]">EMIs, subscriptions, and bills due within 30 days</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              Calendar
            </button>
          </div>
          {overview && overview.upcomingPayments.length > 0 ? (
            <div className="divide-y divide-[#34352F]/70">
              {overview.upcomingPayments.slice(0, 8).map((up) => (
                <div key={up.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F3F0E8] truncate">{up.title}</p>
                    <p className="text-xs text-[#77776F] mt-0.5">
                      <span>{up.category}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">{formatDateDisplay(up.dueDate, df)}</span>
                      <span className="mx-1.5">·</span>
                      <span className={up.status === 'overdue' ? 'text-[#C77C75] font-medium' : 'text-[#D2A65F]'}>
                        {up.status === 'overdue' ? 'Overdue' : 'Upcoming'}
                      </span>
                    </p>
                  </div>
                  <span className="text-sm font-mono tabular-nums font-medium text-[#F3F0E8] shrink-0">
                    {formatCurrency(up.amount, cur)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-5">
              <EmptyState
                title="No upcoming payments due"
                description="Scheduled EMIs, subscription renewals, and utility bills will appear here."
                actionLabel="Add Bill"
                onAction={() => onNavigate('bills')}
              />
            </div>
          )}
        </Surface>
      </section>
    </div>
  );
};
