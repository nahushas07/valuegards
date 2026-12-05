import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { ChartConfiguration } from 'chart.js';
import { apiRequest } from '../lib/api.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  formatCurrency,
  getCurrentMonthKey,
  sumMoney,
} from '../lib/finance.ts';
import type { BudgetStatus, CategoryRecord, UserProfile } from '../types/finance.ts';
import { ChartCanvas } from '../components/ChartCanvas.tsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  Field,
  inputClass,
  Modal,
  SectionHeader,
  Surface,
} from '../components/UI.tsx';

interface BudgetsPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const BudgetsPage: React.FC<BudgetsPageProps> = ({ user, onDataChanged }) => {
  const [month, setMonth] = useState(getCurrentMonthKey());
  const [budgets, setBudgets] = useState<BudgetStatus[]>([]);
  const [comparison, setComparison] = useState<Array<{ month: string; budgeted: number; spent: number }>>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BudgetStatus | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Food');
  const [period, setPeriod] = useState<'weekly' | 'monthly'>('monthly');
  const [limitAmount, setLimitAmount] = useState('');
  const [alertThreshold, setAlertThreshold] = useState('80');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BudgetStatus | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async (targetMonth = month) => {
    setLoading(true);
    setError(null);
    try {
      const [bRes, cRes] = await Promise.all([
        apiRequest<{
          budgets: BudgetStatus[];
          comparison: Array<{ month: string; budgeted: number; spent: number }>;
        }>(`/api/budgets?month=${encodeURIComponent(targetMonth)}`),
        apiRequest<{ categories: CategoryRecord[] }>('/api/categories'),
      ]);
      setBudgets(bRes.budgets);
      setComparison(bRes.comparison);
      setCategories(cRes.categories.filter((c) => c.type === 'expense'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load budgets.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(month);
  }, [month]);

  const categoryOptions = useMemo(
    () => ['All', ...Array.from(new Set([...DEFAULT_EXPENSE_CATEGORIES, ...categories.map((c) => c.name)]))],
    [categories]
  );

  const totalBudgeted = sumMoney(budgets.map((b) => b.limitAmountNum));
  const totalSpent = sumMoney(budgets.map((b) => b.spent));
  const overallUtil = totalBudgeted > 0 ? Math.round((totalSpent / totalBudgeted) * 100) : 0;

  const comparisonChartConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: comparison.map((c) => c.month),
        datasets: [
          {
            label: 'Budgeted Limit',
            data: comparison.map((c) => c.budgeted),
            backgroundColor: '#C6A66A',
            borderRadius: 2,
          },
          {
            label: 'Actual Spending',
            data: comparison.map((c) => c.spent),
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
            ticks: { callback: (v) => formatCurrency(Number(v), user.currency) },
          },
        },
      },
    }),
    [comparison, user.currency]
  );

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategory('Food');
    setPeriod('monthly');
    setLimitAmount('');
    setAlertThreshold('80');
    setModalOpen(true);
  };

  const openEdit = (b: BudgetStatus) => {
    setEditing(b);
    setName(b.name);
    setCategory(b.category);
    setPeriod(b.period);
    setLimitAmount(String(b.limitAmountNum));
    setAlertThreshold(String(b.alertThreshold));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name,
        category,
        period,
        limitAmount: Number(limitAmount),
        month,
        alertThreshold: Number(alertThreshold),
      };
      if (editing) {
        await apiRequest(`/api/budgets/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Budget updated.');
      } else {
        await apiRequest('/api/budgets', { method: 'POST', body: payload });
        setSuccess('Budget created.');
      }
      setModalOpen(false);
      await loadData(month);
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to save budget.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/budgets/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Budget removed.');
      await loadData(month);
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete budget.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Budgets"
        subtitle="Set weekly or monthly spending limits with live utilization tracking and limit warnings."
        actions={
          <>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className={`${inputClass} w-auto`}
              aria-label="Select budget month"
            />
            <Button variant="primary" size="sm" onClick={openAdd}>
              <Plus className="w-3.5 h-3.5" />
              Create Budget
            </Button>
          </>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Total Allocated ({month})</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {formatCurrency(totalBudgeted, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Tracked Spending</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(totalSpent, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Overall Utilization</p>
          <p
            className={`mt-2 text-2xl font-mono tabular-nums font-semibold ${
              overallUtil >= 100
                ? 'text-[#C77C75]'
                : overallUtil >= 80
                  ? 'text-[#D2A65F]'
                  : 'text-[#86A98B]'
            }`}
          >
            {overallUtil}%
          </p>
        </Surface>
      </div>

      {loading ? (
        <Surface className="p-6 text-sm text-[#A5A49A]">Calculating budget utilization...</Surface>
      ) : budgets.length === 0 ? (
        <EmptyState
          title={`No budgets defined for ${month}`}
          description="Create category-wise or weekly spending limits to monitor real-time utilization."
          actionLabel="Create Budget"
          onAction={openAdd}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {budgets.map((b) => {
            const barColor =
              b.state === 'exceeded'
                ? 'bg-[#C77C75]'
                : b.state === 'warning'
                  ? 'bg-[#D2A65F]'
                  : 'bg-[#86A98B]';
            const stateText =
              b.state === 'exceeded'
                ? 'Exceeded'
                : b.state === 'warning'
                  ? 'Approaching Limit'
                  : 'On Track';
            const stateColor =
              b.state === 'exceeded'
                ? 'text-[#C77C75]'
                : b.state === 'warning'
                  ? 'text-[#D2A65F]'
                  : 'text-[#86A98B]';

            return (
              <Surface
                key={b.id}
                className={`p-5 ${b.state === 'exceeded' ? 'border-[#C77C75]/60' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#F3F0E8]">{b.name}</h3>
                    <p className="mt-0.5 text-xs text-[#A5A49A]">
                      <span>{b.category}</span>
                      <span className="mx-1.5">·</span>
                      <span className="capitalize">{b.period}</span>
                      <span className="mx-1.5">·</span>
                      <span className={stateColor}>{stateText}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(b)}
                      aria-label={`Edit ${b.name}`}
                      className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(b)}
                      aria-label={`Delete ${b.name}`}
                      className="p-1.5 text-[#A5A49A] hover:text-[#C77C75] hover:bg-[#272823] rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 h-2 bg-[#181916] rounded overflow-hidden">
                  <div
                    className={`h-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, b.utilization)}%` }}
                  />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3 text-xs pt-3 border-t border-[#34352F]/70">
                  <div>
                    <p className="text-[#77776F]">Spent</p>
                    <p className="mt-0.5 font-mono tabular-nums font-medium text-[#F3F0E8]">
                      {formatCurrency(b.spent, user.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77776F]">{b.remaining >= 0 ? 'Remaining' : 'Over Budget'}</p>
                    <p
                      className={`mt-0.5 font-mono tabular-nums font-medium ${
                        b.remaining >= 0 ? 'text-[#86A98B]' : 'text-[#C77C75]'
                      }`}
                    >
                      {formatCurrency(Math.abs(b.remaining), user.currency)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[#77776F]">Limit / Util</p>
                    <p className="mt-0.5 font-mono tabular-nums font-medium text-[#D8C69E]">
                      {formatCurrency(b.limitAmountNum, user.currency)} · {b.utilization}%
                    </p>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {comparison.length > 0 && (
        <Surface className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Monthly Budget Comparison</h2>
            <p className="text-xs text-[#77776F]">Total allocated budgets against actual monthly spending</p>
          </div>
          <ChartCanvas config={comparisonChartConfig} height={220} ariaLabel="Monthly budget comparison chart" />
        </Surface>
      )}

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Budget' : 'Create Budget'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Budget Name" required>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monthly Food & Dining"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" required>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c === 'All' ? 'All Categories (Overall)' : c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Period" required>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as 'weekly' | 'monthly')}
                className={inputClass}
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly (Rolling 7 days)</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={`Limit Amount (${user.currency})`} required>
              <input
                type="number"
                required
                step="0.01"
                min="1"
                value={limitAmount}
                onChange={(e) => setLimitAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Warning Threshold (%)" required hint="Alerts when spending crosses this %">
              <input
                type="number"
                required
                min="50"
                max="100"
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Budget' : 'Save Budget'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Budget"
        message={`Remove budget "${deleteTarget?.name}" for ${deleteTarget?.month}?`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
