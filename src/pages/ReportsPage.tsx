import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ChartConfiguration } from 'chart.js';
import { apiRequest } from '../lib/api.ts';
import {
  addMonthsISO,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
} from '../lib/finance.ts';
import type { UserProfile } from '../types/finance.ts';
import { ChartCanvas } from '../components/ChartCanvas.tsx';
import { Button, EmptyState, FeedbackBanner, inputClass, SectionHeader, Surface } from '../components/UI.tsx';

interface ReportsPageProps {
  user: UserProfile;
}

interface ReportResponse {
  filters: {
    startDate: string;
    endDate: string;
    category: string;
    reportType: string;
    prevStart: string;
    prevEnd: string;
  };
  totals: {
    totalIncome: number;
    totalExpenses: number;
    totalEmiPaid: number;
    totalSavingsAdded: number;
    netCashflow: number;
    prevTotalIncome: number;
    prevTotalExpenses: number;
  };
  categoryBreakdown: Array<{ category: string; amount: number; sharePct: number }>;
  subscriptionSummary: Array<{
    id: number;
    name: string;
    provider: string;
    category: string;
    billingCycle: string;
    amount: number;
    monthlyCost: number;
    annualCost: number;
    renewalDate: string;
  }>;
  rangeBudgets: Array<{
    id: number;
    name: string;
    category: string;
    month: string;
    limit: number;
    spent: number;
    remaining: number;
    utilization: number;
  }>;
  savingsProgress: Array<{
    id: number;
    name: string;
    target: number;
    current: number;
    remaining: number;
    progressPct: number;
    targetDate: string;
  }>;
  rows: Array<{
    date: string;
    type: string;
    title: string;
    category: string;
    paymentMethod: string;
    amount: number;
    notes: string;
  }>;
}

type ReportType =
  | 'summary'
  | 'income'
  | 'expenses'
  | 'budgets'
  | 'subscriptions'
  | 'loans'
  | 'savings';

export const ReportsPage: React.FC<ReportsPageProps> = ({ user }) => {
  const today = getTodayISO();
  const [reportType, setReportType] = useState<ReportType>('summary');
  const [startDate, setStartDate] = useState(() => addMonthsISO(today, -3, 1));
  const [endDate, setEndDate] = useState(today);
  const [category, setCategory] = useState('All');
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cur = user.currency;

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ startDate, endDate, category, reportType });
      const res = await apiRequest<ReportResponse>(`/api/reports?${qs.toString()}`);
      setReport(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [startDate, endDate, category, reportType]);

  const displayedRows = useMemo(() => {
    if (!report) return [];
    if (reportType === 'income') return report.rows.filter((r) => r.type === 'Income');
    if (reportType === 'expenses') return report.rows.filter((r) => r.type === 'Expense');
    if (reportType === 'loans') return report.rows.filter((r) => r.type.startsWith('Loan'));
    return report.rows;
  }, [report, reportType]);

  const chartConfig = useMemo<ChartConfiguration>(() => {
    if (!report) {
      return { type: 'bar', data: { labels: [], datasets: [] } };
    }
    if (reportType === 'budgets') {
      return {
        type: 'bar',
        data: {
          labels: report.rangeBudgets.map((b) => b.name),
          datasets: [
            { label: 'Limit', data: report.rangeBudgets.map((b) => b.limit), backgroundColor: '#C6A66A' },
            { label: 'Spent', data: report.rangeBudgets.map((b) => b.spent), backgroundColor: '#5C5D54' },
          ],
        },
      };
    }
    if (reportType === 'savings') {
      return {
        type: 'bar',
        data: {
          labels: report.savingsProgress.map((g) => g.name),
          datasets: [
            { label: 'Saved', data: report.savingsProgress.map((g) => g.current), backgroundColor: '#86A98B' },
            { label: 'Remaining', data: report.savingsProgress.map((g) => g.remaining), backgroundColor: '#484940' },
          ],
        },
        options: { scales: { x: { stacked: true }, y: { stacked: true } } },
      };
    }
    if (reportType === 'subscriptions') {
      return {
        type: 'bar',
        data: {
          labels: report.subscriptionSummary.map((s) => s.name),
          datasets: [
            {
              label: 'Annualized Cost',
              data: report.subscriptionSummary.map((s) => s.annualCost),
              backgroundColor: '#C6A66A',
            },
          ],
        },
      };
    }
    return {
      type: 'bar',
      data: {
        labels: report.categoryBreakdown.map((c) => c.category),
        datasets: [
          {
            label: 'Category Expenditure',
            data: report.categoryBreakdown.map((c) => c.amount),
            backgroundColor: '#C6A66A',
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
  }, [report, reportType, cur]);

  const buildActiveExportTable = (): { headers: string[]; body: string[][]; title: string } => {
    if (!report) return { headers: [], body: [], title: 'VALUEGUARDS Financial Report' };
    if (reportType === 'budgets') {
      return {
        title: 'Budget Utilization Report',
        headers: ['Month', 'Budget Name', 'Category', 'Limit', 'Spent', 'Remaining', 'Utilization'],
        body: report.rangeBudgets.map((b) => [
          b.month,
          b.name,
          b.category,
          formatCurrency(b.limit, cur, true),
          formatCurrency(b.spent, cur, true),
          formatCurrency(b.remaining, cur, true),
          `${b.utilization}%`,
        ]),
      };
    }
    if (reportType === 'subscriptions') {
      return {
        title: 'Subscription Costs Report',
        headers: ['Service', 'Provider', 'Category', 'Cycle', 'Charge', 'Monthly Est.', 'Annual Est.', 'Next Renewal'],
        body: report.subscriptionSummary.map((s) => [
          s.name,
          s.provider,
          s.category,
          s.billingCycle,
          formatCurrency(s.amount, cur, true),
          formatCurrency(s.monthlyCost, cur, true),
          formatCurrency(s.annualCost, cur, true),
          formatDateDisplay(s.renewalDate, user.dateFormat),
        ]),
      };
    }
    if (reportType === 'savings') {
      return {
        title: 'Savings Goals Progress Report',
        headers: ['Goal', 'Target Date', 'Target', 'Saved', 'Remaining', 'Progress'],
        body: report.savingsProgress.map((g) => [
          g.name,
          formatDateDisplay(g.targetDate, user.dateFormat),
          formatCurrency(g.target, cur, true),
          formatCurrency(g.current, cur, true),
          formatCurrency(g.remaining, cur, true),
          `${g.progressPct}%`,
        ]),
      };
    }
    const labelMap: Record<string, string> = {
      summary: 'Financial Summary Report',
      income: 'Income Ledger Report',
      expenses: 'Expenses Ledger Report',
      loans: 'Loan Repayments Report',
    };
    return {
      title: labelMap[reportType] || 'Financial Report',
      headers: ['Date', 'Type', 'Title', 'Category', 'Method', 'Amount'],
      body: displayedRows.map((r) => [
        formatDateDisplay(r.date, user.dateFormat),
        r.type,
        r.title,
        r.category,
        r.paymentMethod,
        formatCurrency(r.amount, cur, true),
      ]),
    };
  };

  const handleExportCsv = () => {
    const { headers, body } = buildActiveExportTable();
    const escapeCell = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
    const csvLines = [
      headers.map(escapeCell).join(','),
      ...body.map((row) => row.map(escapeCell).join(',')),
    ].join('\n');

    const blob = new Blob([csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VALUEGUARDS_${reportType}_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    if (!report) return;
    const { headers, body, title } = buildActiveExportTable();
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(25, 25, 22);
    doc.text('VALUEGUARDS', 40, 44);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.text(title, 40, 64);

    doc.setFontSize(9);
    doc.setTextColor(95, 95, 88);
    doc.text(
      `Account: ${user.fullName} (${user.email})  |  Period: ${startDate} to ${endDate}  |  Category: ${category}`,
      40,
      82
    );

    doc.setTextColor(30, 30, 28);
    doc.setFontSize(9.5);
    doc.text(
      `Income: ${formatCurrency(report.totals.totalIncome, cur)}   |   Expenses: ${formatCurrency(report.totals.totalExpenses, cur)}   |   EMI Paid: ${formatCurrency(report.totals.totalEmiPaid, cur)}   |   Net Cashflow: ${formatCurrency(report.totals.netCashflow, cur)}`,
      40,
      102
    );

    autoTable(doc, {
      startY: 118,
      head: [headers],
      body,
      theme: 'grid',
      headStyles: { fillColor: [32, 33, 30], textColor: [216, 198, 158], fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [30, 30, 28] },
      alternateRowStyles: { fillColor: [246, 245, 240] },
      margin: { left: 40, right: 40 },
    });

    doc.save(`VALUEGUARDS_${reportType}_${startDate}_to_${endDate}.pdf`);
  };

  const categoryChoices = useMemo(
    () => ['All', ...Array.from(new Set([...DEFAULT_INCOME_CATEGORIES, ...DEFAULT_EXPENSE_CATEGORIES]))],
    []
  );

  const exportPreview = buildActiveExportTable();

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reports"
        subtitle="Generate filtered financial statements with period comparisons and matched PDF or CSV exports."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={!report || loading}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
            <Button variant="primary" size="sm" onClick={handleExportPdf} disabled={!report || loading}>
              <FileText className="w-3.5 h-3.5" />
              Export PDF
            </Button>
          </>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}

      {/* Filter Bar */}
      <Surface className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className={inputClass}
            aria-label="Report type"
          >
            <option value="summary">Financial Summary (All)</option>
            <option value="income">Monthly / Period Income</option>
            <option value="expenses">Monthly / Period Expenses</option>
            <option value="budgets">Budget Utilization</option>
            <option value="subscriptions">Subscription Costs</option>
            <option value="loans">Loan Repayments</option>
            <option value="savings">Savings Progress</option>
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={inputClass}
            aria-label="Filter category"
          >
            {categoryChoices.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputClass}
            aria-label="Report start date"
          />

          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
            aria-label="Report end date"
          />
        </div>
      </Surface>

      {/* Period Summary with Previous Period Comparison */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Surface className="p-5">
            <p className="text-xs text-[#A5A49A]">Period Income</p>
            <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#86A98B]">
              {formatCurrency(report.totals.totalIncome, cur)}
            </p>
            <p className="mt-1 text-xs font-mono tabular-nums text-[#77776F]">
              Prev period: {formatCurrency(report.totals.prevTotalIncome, cur)}
            </p>
          </Surface>
          <Surface className="p-5">
            <p className="text-xs text-[#A5A49A]">Period Expenses</p>
            <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
              {formatCurrency(report.totals.totalExpenses, cur)}
            </p>
            <p className="mt-1 text-xs font-mono tabular-nums text-[#77776F]">
              Prev period: {formatCurrency(report.totals.prevTotalExpenses, cur)}
            </p>
          </Surface>
          <Surface className="p-5">
            <p className="text-xs text-[#A5A49A]">Loan Repayments Paid</p>
            <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D2A65F]">
              {formatCurrency(report.totals.totalEmiPaid, cur)}
            </p>
            <p className="mt-1 text-xs font-mono tabular-nums text-[#77776F]">
              Savings added: {formatCurrency(report.totals.totalSavingsAdded, cur)}
            </p>
          </Surface>
          <Surface className="p-5">
            <p className="text-xs text-[#A5A49A]">Net Cashflow</p>
            <p
              className={`mt-2 text-2xl font-mono tabular-nums font-semibold ${
                report.totals.netCashflow >= 0 ? 'text-[#D8C69E]' : 'text-[#C77C75]'
              }`}
            >
              {formatCurrency(report.totals.netCashflow, cur)}
            </p>
            <p className="mt-1 text-xs font-mono tabular-nums text-[#77776F]">
              {startDate} → {endDate}
            </p>
          </Surface>
        </div>
      )}

      {/* Report Chart */}
      {report && (
        <Surface className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">{exportPreview.title} — Chart</h2>
            <p className="text-xs text-[#77776F]">
              Exact dataset reflected in the table and PDF/CSV export
            </p>
          </div>
          <ChartCanvas config={chartConfig} height={230} ariaLabel="Filtered financial report chart" />
        </Surface>
      )}

      {/* Report Data Table */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#34352F] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F3F0E8]">
            {exportPreview.title} ({exportPreview.body.length} rows)
          </h2>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-[#A5A49A]">Compiling statement...</div>
        ) : exportPreview.body.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No records found for these filters"
              description="Expand the selected date range or switch the category filter to All."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  {exportPreview.headers.map((h) => (
                    <th key={h} className="py-3.5 px-4 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {exportPreview.body.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#272823]/60">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`py-3 px-4 whitespace-nowrap ${
                          ci === row.length - 1 ? 'font-mono tabular-nums text-[#D8C69E]' : 'text-[#F3F0E8]'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
};
