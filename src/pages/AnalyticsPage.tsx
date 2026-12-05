import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ChartConfiguration } from 'chart.js';
import { apiRequest } from '../lib/api.ts';
import { formatCurrency } from '../lib/finance.ts';
import type { FinancialOverview, UserProfile } from '../types/finance.ts';
import { ChartCanvas } from '../components/ChartCanvas.tsx';
import { Button, FeedbackBanner, inputClass, SectionHeader, Surface } from '../components/UI.tsx';

interface AnalyticsPageProps {
  user: UserProfile;
  overview: FinancialOverview | null;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({ user, overview }) => {
  const cur = user.currency;
  const [question, setQuestion] = useState('');
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const series = overview?.charts.monthlySeries || [];
  const cats = overview?.charts.expenseByCategory || [];
  const s = overview?.summary;

  const savingsRate =
    s && s.monthlyIncome > 0
      ? Math.round(((s.monthlyIncome - s.monthlyExpenses - s.monthlyEmiCommitments) / s.monthlyIncome) * 100)
      : 0;
  const debtToIncome =
    s && s.monthlyIncome > 0 ? Math.round((s.monthlyEmiCommitments / s.monthlyIncome) * 100) : 0;
  const fixedSubsShare =
    s && s.monthlyExpenses > 0
      ? Math.round((s.monthlySubscriptionCommitments / s.monthlyExpenses) * 100)
      : 0;

  const cashflowChart = useMemo<ChartConfiguration>(
    () => ({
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
            backgroundColor: '#66675D',
            borderRadius: 2,
          },
          {
            label: 'Net Cashflow',
            data: series.map((m) => m.netCashflow),
            backgroundColor: '#86A98B',
            borderRadius: 2,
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
    }),
    [series, cur]
  );

  const categoryBarChart = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: cats.slice(0, 8).map((c) => c.category),
        datasets: [
          {
            label: 'Spending',
            data: cats.slice(0, 8).map((c) => c.amount),
            backgroundColor: '#C6A66A',
            borderRadius: 2,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        plugins: { legend: { display: false } },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: '#2B2C27' },
            ticks: { callback: (v) => formatCurrency(Number(v), cur) },
          },
          y: { grid: { display: false } },
        },
      },
    }),
    [cats, cur]
  );

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest<{ explanation: string }>('/api/insights/ai-explain', {
        method: 'POST',
        body: { question: question.trim() || undefined },
      });
      setAiResponse(res.explanation);
    } catch (err: any) {
      setAiError(err?.message || 'AI explanation service unavailable.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Analytics"
        subtitle="Key personal finance ratios, multi-month cashflow trends, and smart rule-based spending analysis."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Net Savings Rate</p>
          <p
            className={`mt-2 text-2xl font-mono tabular-nums font-semibold ${
              savingsRate >= 20 ? 'text-[#86A98B]' : savingsRate >= 10 ? 'text-[#D2A65F]' : 'text-[#C77C75]'
            }`}
          >
            {savingsRate}%
          </p>
          <p className="mt-1 text-xs text-[#77776F]">Income retained after spend & EMIs</p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Debt-to-Income Ratio (EMI)</p>
          <p
            className={`mt-2 text-2xl font-mono tabular-nums font-semibold ${
              debtToIncome <= 25 ? 'text-[#86A98B]' : debtToIncome <= 40 ? 'text-[#D2A65F]' : 'text-[#C77C75]'
            }`}
          >
            {debtToIncome}%
          </p>
          <p className="mt-1 text-xs text-[#77776F]">Monthly EMIs / Monthly Income</p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Subscription Spend Share</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {fixedSubsShare}%
          </p>
          <p className="mt-1 text-xs text-[#77776F]">Active recurring plans / Monthly Spend</p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Financial Health Score</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#C6A66A]">
            {overview?.financialHealth.score ?? 0} / 100
          </p>
          <p className="mt-1 text-xs text-[#77776F]">Educational five-pillar index</p>
        </Surface>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-7 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Six-Month Cashflow Architecture</h2>
            <p className="text-xs text-[#77776F]">Income, operating expenses, and net surplus</p>
          </div>
          <ChartCanvas config={cashflowChart} height={260} ariaLabel="Six month cashflow bar chart" />
        </Surface>

        <Surface className="xl:col-span-5 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Top Expense Categories</h2>
            <p className="text-xs text-[#77776F]">Ranked by total expenditure</p>
          </div>
          <ChartCanvas config={categoryBarChart} height={260} ariaLabel="Top expense categories chart" />
        </Surface>
      </div>

      {/* Smart Rule-Based Insights + Optional AI Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-6 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Rule-Based Spending Insights</h2>
            <p className="text-xs text-[#77776F]">Deterministic signals computed directly from PostgreSQL records</p>
          </div>
          <div className="divide-y divide-[#34352F]">
            {(overview?.insights || []).map((ins) => (
              <div key={ins.id} className="py-3.5 first:pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[#F3F0E8]">{ins.title}</p>
                  {ins.metric && (
                    <span className="text-xs font-mono tabular-nums text-[#D8C69E]">{ins.metric}</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#A5A49A]">{ins.detail}</p>
              </div>
            ))}
          </div>
        </Surface>

        <Surface className="xl:col-span-6 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">AI Financial Summary Explanation</h2>
            <p className="text-xs text-[#77776F]">
              Ask a question about your aggregated totals. Only sanitized summary metrics are analyzed; no credentials or PII are sent.
            </p>
          </div>
          <form onSubmit={handleAskAi} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Where is my biggest opportunity to raise my savings rate?"
              className={inputClass}
            />
            <Button type="submit" variant="primary" disabled={aiLoading}>
              <Sparkles className="w-3.5 h-3.5" />
              {aiLoading ? 'Generating...' : 'Explain'}
            </Button>
          </form>
          {aiError && <FeedbackBanner type="error" message={aiError} onDismiss={() => setAiError(null)} />}
          {aiResponse && (
            <div className="p-4 rounded bg-[#181916] border border-[#34352F] text-sm text-[#D8C69E]/90 leading-relaxed whitespace-pre-line">
              {aiResponse}
            </div>
          )}
          <p className="text-[11px] text-[#77776F]">
            Distinguishes recorded actuals from illustrative observations. Educational commentary only — not certified financial advice.
          </p>
        </Surface>
      </div>
    </div>
  );
};
