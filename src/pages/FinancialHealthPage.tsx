import React, { useMemo, useState } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import type { ChartConfiguration } from 'chart.js';
import { formatCurrency, sumMoney } from '../lib/finance.ts';
import type { FinancialOverview, UserProfile } from '../types/finance.ts';
import { ChartCanvas } from '../components/ChartCanvas.tsx';
import { Button, SectionHeader, Surface } from '../components/UI.tsx';

interface FinancialHealthPageProps {
  user: UserProfile;
  overview: FinancialOverview | null;
}

export const FinancialHealthPage: React.FC<FinancialHealthPageProps> = ({ user, overview }) => {
  const cur = user.currency;
  const fh = overview?.financialHealth;
  const summary = overview?.summary;

  // What-If Financial Simulator state (strictly local calculations; never mutates DB)
  const [extraMonthlySavings, setExtraMonthlySavings] = useState(5000);
  const [foodCutPercent, setFoodCutPercent] = useState(15);
  const [budgetReductionAmount, setBudgetReductionAmount] = useState(2000);
  const [extraLoanRepayment, setExtraLoanRepayment] = useState(3000);
  const [cancelledSubIds, setCancelledSubIds] = useState<number[]>([]);

  const foodMonthlySpend = useMemo(() => {
    const found = overview?.charts.expenseByCategory.find(
      (c) => c.category.toLowerCase() === 'food'
    );
    return found?.amount || 0;
  }, [overview]);

  const subsList = overview?.subscriptionLeakAnalysis || [];

  const simResults = useMemo(() => {
    const foodSavings = Math.round((foodMonthlySpend * foodCutPercent) / 100);
    const cancelledSubsMonthly = sumMoney(
      subsList.filter((s) => cancelledSubIds.includes(s.id)).map((s) => s.monthlyCost)
    );
    const totalMonthlyReduction = foodSavings + cancelledSubsMonthly + budgetReductionAmount;
    const estMonthlySavings = totalMonthlyReduction + extraMonthlySavings;
    const estAnnualSavings = estMonthlySavings * 12;

    const currentAvail = summary?.availableBalance ?? 0;
    const projectedBalance12m =
      currentAvail +
      ((summary?.monthlyIncome ?? 0) -
        (summary?.monthlyExpenses ?? 0) -
        (summary?.monthlyEmiCommitments ?? 0) +
        totalMonthlyReduction -
        extraLoanRepayment) *
        12;

    // Approximate loan payoff acceleration if user has active loans
    const outstanding = summary?.outstandingLoanBalance ?? 0;
    const currentEmi = summary?.monthlyEmiCommitments ?? 0;
    let estLoanMonthsReduced = 0;
    let estLoanInterestSaved = 0;
    if (outstanding > 0 && currentEmi > 0 && extraLoanRepayment > 0) {
      const approxMonthlyRate = 0.09 / 12;
      const calcMonths = (pay: number) => {
        let bal = outstanding;
        let m = 0;
        let intr = 0;
        while (bal > 0 && m < 360) {
          m++;
          const i = bal * approxMonthlyRate;
          if (pay <= i) return { m: 360, intr };
          intr += i;
          bal = Math.max(0, bal - (pay - i));
        }
        return { m, intr };
      };
      const base = calcMonths(currentEmi);
      const rev = calcMonths(currentEmi + extraLoanRepayment);
      estLoanMonthsReduced = Math.max(0, base.m - rev.m);
      estLoanInterestSaved = Math.max(0, Math.round(base.intr - rev.intr));
    }

    return {
      foodSavings,
      cancelledSubsMonthly,
      totalMonthlyReduction,
      estMonthlySavings,
      estAnnualSavings,
      projectedBalance12m,
      estLoanMonthsReduced,
      estLoanInterestSaved,
    };
  }, [
    foodMonthlySpend,
    foodCutPercent,
    subsList,
    cancelledSubIds,
    budgetReductionAmount,
    extraMonthlySavings,
    extraLoanRepayment,
    summary,
  ]);

  const historyConfig = useMemo<ChartConfiguration>(() => {
    const hist = fh?.history || [];
    return {
      type: 'line',
      data: {
        labels: hist.map((h) => h.label),
        datasets: [
          {
            label: 'Financial Health Score',
            data: hist.map((h) => h.score),
            borderColor: '#C6A66A',
            backgroundColor: 'rgba(198, 166, 106, 0.14)',
            fill: true,
            tension: 0.25,
            pointRadius: 3.5,
            pointBackgroundColor: '#D8C69E',
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false } },
          y: {
            min: 0,
            max: 100,
            grid: { color: '#2B2C27' },
          },
        },
      },
    };
  }, [fh]);

  const toggleSub = (id: number) => {
    setCancelledSubIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const resetSim = () => {
    setExtraMonthlySavings(0);
    setFoodCutPercent(0);
    setBudgetReductionAmount(0);
    setExtraLoanRepayment(0);
    setCancelledSubIds([]);
  };

  const score = fh?.score ?? 0;
  const scoreTone =
    score >= 75 ? 'text-[#86A98B]' : score >= 50 ? 'text-[#D2A65F]' : 'text-[#C77C75]';
  const scoreStanding =
    score >= 75 ? 'Strong Standing' : score >= 50 ? 'Balanced — Room to Strengthen' : 'Needs Attention';

  return (
    <div className="space-y-8">
      <SectionHeader
        title="Financial Health"
        subtitle="Transparent educational self-assessment out of 100 and interactive what-if planning simulator."
      />

      {/* Score Overview + Historical Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-5 p-6 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs text-[#A5A49A]">Educational Financial Health Score</p>
            <div className="mt-3 flex items-baseline gap-3">
              <span className={`text-5xl font-mono tabular-nums font-semibold ${scoreTone}`}>
                {score}
              </span>
              <span className="text-lg font-mono text-[#77776F]">/ 100</span>
            </div>
            <p className={`mt-2 text-sm font-medium ${scoreTone}`}>{scoreStanding}</p>
            <p className="mt-3 text-xs text-[#A5A49A] leading-relaxed">
              Calculated directly from five measurable pillars: savings retention (25 pts), monthly budget adherence (20 pts), EMI debt-to-income ratio (20 pts), 30-day obligation coverage (15 pts), and multi-month spending consistency (20 pts).
            </p>
          </div>

          <div className="pt-4 border-t border-[#34352F] text-[11px] text-[#77776F] leading-relaxed">
            {fh?.disclaimer ||
              'Educational self-assessment based strictly on your recorded VALUEGUARDS data. Not an official credit score.'}
          </div>
        </Surface>

        <Surface className="xl:col-span-7 p-6">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Monthly Score History</h2>
            <p className="text-xs text-[#77776F]">Six-month educational health progression</p>
          </div>
          <ChartCanvas config={historyConfig} height={230} ariaLabel="Monthly financial health score chart" />
        </Surface>
      </div>

      {/* 5-Pillar Score Breakdown & Recommendations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-7 p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Component Score Breakdown</h2>
            <p className="text-xs text-[#77776F]">Exact points earned in each weighted category</p>
          </div>
          <div className="space-y-4">
            {(fh?.breakdown || []).map((item) => {
              const pct = item.maxScore > 0 ? Math.round((item.score / item.maxScore) * 100) : 0;
              const barColor =
                pct >= 75 ? 'bg-[#86A98B]' : pct >= 50 ? 'bg-[#D2A65F]' : 'bg-[#C77C75]';
              return (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#F3F0E8]">{item.label}</span>
                    <span className="font-mono tabular-nums text-[#D8C69E]">
                      {item.score} / {item.maxScore}
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#181916] rounded overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-xs text-[#77776F]">{item.explanation}</p>
                </div>
              );
            })}
          </div>
        </Surface>

        <Surface className="xl:col-span-5 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Practical Recommendations</h2>
            <p className="text-xs text-[#77776F]">Targeted steps based on your lowest-scoring factors</p>
          </div>
          <ul className="divide-y divide-[#34352F]">
            {(fh?.recommendations || []).map((rec, idx) => (
              <li key={idx} className="py-3.5 first:pt-1 text-sm text-[#A5A49A] leading-relaxed">
                <span className="font-mono text-xs text-[#C6A66A] mr-2">0{idx + 1}.</span>
                {rec}
              </li>
            ))}
          </ul>
        </Surface>
      </div>

      {/* Interactive What-If Financial Simulator */}
      <Surface className="p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#34352F]">
          <div className="flex items-start gap-3">
            <Sliders className="w-5 h-5 text-[#C6A66A] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-[#F3F0E8]">
                What-If Financial Simulator
              </h2>
              <p className="text-xs text-[#A5A49A] mt-0.5">
                Model savings, spending adjustments, subscription cancellations, and extra loan repayments. Simulations never modify your actual records.
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={resetSim}>
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Inputs
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls */}
          <div className="lg:col-span-7 space-y-5">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#A5A49A]">Additional Monthly Savings Allocation</span>
                <span className="font-mono tabular-nums text-[#D8C69E]">
                  {formatCurrency(extraMonthlySavings, cur)}/mo
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="50000"
                step="500"
                value={extraMonthlySavings}
                onChange={(e) => setExtraMonthlySavings(Number(e.target.value))}
                className="w-full accent-[#C6A66A]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#A5A49A]">
                  Reduce Food Spending (Current: {formatCurrency(foodMonthlySpend, cur)}/mo)
                </span>
                <span className="font-mono tabular-nums text-[#D8C69E]">
                  -{foodCutPercent}% ({formatCurrency(simResults.foodSavings, cur)}/mo)
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="50"
                step="5"
                value={foodCutPercent}
                onChange={(e) => setFoodCutPercent(Number(e.target.value))}
                className="w-full accent-[#C6A66A]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#A5A49A]">Monthly Discretionary Budget Adjustment</span>
                <span className="font-mono tabular-nums text-[#D8C69E]">
                  -{formatCurrency(budgetReductionAmount, cur)}/mo
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="30000"
                step="500"
                value={budgetReductionAmount}
                onChange={(e) => setBudgetReductionAmount(Number(e.target.value))}
                className="w-full accent-[#C6A66A]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#A5A49A]">Extra Monthly Loan Repayment</span>
                <span className="font-mono tabular-nums text-[#D8C69E]">
                  +{formatCurrency(extraLoanRepayment, cur)}/mo
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="30000"
                step="500"
                value={extraLoanRepayment}
                onChange={(e) => setExtraLoanRepayment(Number(e.target.value))}
                className="w-full accent-[#C6A66A]"
              />
            </div>

            {subsList.length > 0 && (
              <div className="pt-2">
                <p className="text-xs text-[#A5A49A] mb-2">
                  Test Cancelling Active Subscriptions ({cancelledSubIds.length} selected)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {subsList.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#181916] border border-[#34352F] text-xs cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <input
                          type="checkbox"
                          checked={cancelledSubIds.includes(s.id)}
                          onChange={() => toggleSub(s.id)}
                          className="accent-[#C6A66A]"
                        />
                        <span className="truncate text-[#F3F0E8]">{s.name}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#A5A49A] shrink-0">
                        {formatCurrency(s.monthlyCost, cur)}/mo
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Simulated Outputs */}
          <div className="lg:col-span-5 bg-[#181916] border border-[#34352F] rounded p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#C6A66A]">Estimated Simulation Outcomes</p>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] text-[#77776F]">Est. Monthly Savings Gain</p>
                  <p className="mt-1 text-xl font-mono tabular-nums font-semibold text-[#86A98B]">
                    +{formatCurrency(simResults.estMonthlySavings, cur)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#77776F]">Est. Annual Savings Gain</p>
                  <p className="mt-1 text-xl font-mono tabular-nums font-semibold text-[#D8C69E]">
                    +{formatCurrency(simResults.estAnnualSavings, cur)}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-[#34352F] space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#A5A49A]">Monthly Expense Reduction</span>
                  <span className="font-mono tabular-nums text-[#F3F0E8]">
                    {formatCurrency(simResults.totalMonthlyReduction, cur)}/mo
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A5A49A]">Est. 12-Month Balance Trajectory</span>
                  <span className="font-mono tabular-nums text-[#D8C69E]">
                    {formatCurrency(simResults.projectedBalance12m, cur)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A5A49A]">Est. Loan Tenure Saved</span>
                  <span className="font-mono tabular-nums text-[#86A98B]">
                    {simResults.estLoanMonthsReduced} months
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A5A49A]">Est. Loan Interest Saved</span>
                  <span className="font-mono tabular-nums text-[#86A98B]">
                    {formatCurrency(simResults.estLoanInterestSaved, cur)}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[#77776F] pt-3 border-t border-[#34352F]">
              All simulated outputs are illustrative estimates calculated in-session and do not alter your database ledger.
            </p>
          </div>
        </div>
      </Surface>
    </div>
  );
};
