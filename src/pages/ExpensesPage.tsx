import React, { useEffect, useMemo, useState } from 'react';
import { FolderPlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  sumMoney,
} from '../lib/finance.ts';
import type { CategoryRecord, ExpenseRecord, UserProfile } from '../types/finance.ts';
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

interface ExpensesPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const ExpensesPage: React.FC<ExpensesPageProps> = ({ user, onDataChanged }) => {
  const [records, setRecords] = useState<ExpenseRecord[]>([]);
  const [monthlyTotal, setMonthlyTotal] = useState(0);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<'history' | 'by-category' | 'by-date'>('history');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [date, setDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [expRes, catRes] = await Promise.all([
        apiRequest<{ records: ExpenseRecord[]; monthlyTotal: number }>('/api/expenses'),
        apiRequest<{ categories: CategoryRecord[] }>('/api/categories'),
      ]);
      setRecords(expRes.records);
      setMonthlyTotal(expRes.monthlyTotal);
      setCategories(catRes.categories.filter((c) => c.type === 'expense'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load expenses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set([...DEFAULT_EXPENSE_CATEGORIES, ...categories.map((c) => c.name)]));
  }, [categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = records.filter((r) => {
      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;
      if (startDate && r.date < startDate) return false;
      if (endDate && r.date > endDate) return false;
      if (
        q &&
        !r.title.toLowerCase().includes(q) &&
        !r.category.toLowerCase().includes(q) &&
        !r.notes.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'date_asc') return a.date.localeCompare(b.date);
      if (sortBy === 'amount_desc') return b.amountNum - a.amountNum;
      if (sortBy === 'amount_asc') return a.amountNum - b.amountNum;
      return b.date.localeCompare(a.date);
    });
    return list;
  }, [records, categoryFilter, startDate, endDate, search, sortBy]);

  const filteredSum = sumMoney(filtered.map((r) => r.amountNum));

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const r of filtered) {
      const cur = map.get(r.category) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total = sumMoney([cur.total, r.amountNum]);
      map.set(r.category, cur);
    }
    return Array.from(map.entries())
      .map(([name, val]) => ({
        name,
        count: val.count,
        total: val.total,
        share: filteredSum > 0 ? Math.round((val.total / filteredSum) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [filtered, filteredSum]);

  const dateBreakdown = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const r of filtered) {
      const cur = map.get(r.date) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total = sumMoney([cur.total, r.amountNum]);
      map.set(r.date, cur);
    }
    return Array.from(map.entries())
      .map(([dt, val]) => ({ date: dt, ...val }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [filtered]);

  const openAdd = () => {
    setEditing(null);
    setTitle('');
    setAmount('');
    setCategory(categoryOptions[0] || 'Food');
    setDate(getTodayISO());
    setPaymentMethod('UPI');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (rec: ExpenseRecord) => {
    setEditing(rec);
    setTitle(rec.title);
    setAmount(String(rec.amountNum));
    setCategory(rec.category);
    setDate(rec.date);
    setPaymentMethod(rec.paymentMethod);
    setNotes(rec.notes);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = { title, amount: Number(amount), category, date, paymentMethod, notes };
      if (editing) {
        await apiRequest(`/api/expenses/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Expense updated.');
      } else {
        await apiRequest('/api/expenses', { method: 'POST', body: payload });
        setSuccess('Expense recorded.');
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: { name: newCatName.trim(), type: 'expense' },
      });
      setNewCatName('');
      setCatModalOpen(false);
      setSuccess('Custom category created.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not create custom category.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Expense deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete expense.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Expenses"
        subtitle="Track daily spending, manage custom categories, and inspect category or date summaries."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCatModalOpen(true)}>
              <FolderPlus className="w-3.5 h-3.5" />
              Custom Category
            </Button>
            <Button variant="primary" size="sm" onClick={openAdd}>
              <Plus className="w-3.5 h-3.5" />
              Add Expense
            </Button>
          </>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Current Month Spending</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(monthlyTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Filtered Spending Total</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {formatCurrency(filteredSum, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Filtered Entries</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {filtered.length}
          </p>
        </Surface>
      </div>

      {/* View Switcher + Filters */}
      <Surface className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded">
            {(
              [
                ['history', 'Transaction History'],
                ['by-category', 'Category Report'],
                ['by-date', 'Date-wise Report'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setViewTab(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  viewTab === k ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className={`${inputClass} w-auto min-w-[165px]`}
            aria-label="Sort expenses"
          >
            <option value="date_desc">Newest First</option>
            <option value="date_asc">Oldest First</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#77776F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expenses..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={inputClass}
          >
            <option value="All">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputClass}
            aria-label="Start date"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
            aria-label="End date"
          />
        </div>
      </Surface>

      {/* Content View */}
      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#A5A49A]">Loading expense ledger...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No expenses recorded"
              description="Record your daily expenses to monitor category distribution and budget utilization."
              actionLabel="Add Expense"
              onAction={openAdd}
            />
          </div>
        ) : viewTab === 'history' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Date</th>
                  <th className="py-3.5 px-4">Expense Title</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4">Payment Method</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#272823]/60 transition-colors">
                    <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#A5A49A] whitespace-nowrap">
                      {formatDateDisplay(rec.date, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#F3F0E8]">{rec.title}</p>
                      {rec.notes && <p className="text-xs text-[#77776F] truncate max-w-sm">{rec.notes}</p>}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#D8C69E] whitespace-nowrap">{rec.category}</td>
                    <td className="py-3.5 px-4 text-xs text-[#A5A49A] whitespace-nowrap">{rec.paymentMethod}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#F3F0E8] whitespace-nowrap">
                      {formatCurrency(rec.amountNum, user.currency, true)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(rec)}
                          aria-label={`Edit ${rec.title}`}
                          className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rec)}
                          aria-label={`Delete ${rec.title}`}
                          className="p-1.5 text-[#A5A49A] hover:text-[#C77C75] hover:bg-[#272823] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : viewTab === 'by-category' ? (
          <div className="divide-y divide-[#34352F]/70">
            {categoryBreakdown.map((item) => (
              <div key={item.name} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#F3F0E8]">{item.name}</span>
                    <span className="font-mono tabular-nums text-[#F3F0E8]">
                      {formatCurrency(item.total, user.currency)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 bg-[#181916] rounded overflow-hidden">
                    <div
                      className="h-full bg-[#C6A66A]"
                      style={{ width: `${Math.min(100, item.share)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-[#77776F] font-mono tabular-nums">
                    {item.count} transaction{item.count === 1 ? '' : 's'} · {item.share}% of filtered spend
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Date</th>
                  <th className="py-3.5 px-4 text-right">Transactions</th>
                  <th className="py-3.5 px-5 text-right">Daily Spend Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {dateBreakdown.map((row) => (
                  <tr key={row.date}>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-[#F3F0E8]">
                      {formatDateDisplay(row.date, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#A5A49A]">
                      {row.count}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono tabular-nums font-medium text-[#D8C69E]">
                      {formatCurrency(row.total, user.currency, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Add/Edit Expense Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Expense' : 'Record Expense'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Expense Title" required>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Supermarket Groceries"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={`Amount (${user.currency})`} required>
              <input
                type="number"
                required
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Date" required>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" required>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment Method" required>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className={inputClass}
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes"
              className={inputClass}
            />
          </Field>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Expense' : 'Save Expense'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Custom Category Modal */}
      <Modal
        open={catModalOpen}
        title="Create Custom Expense Category"
        onClose={() => setCatModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateCategory} className="space-y-4">
          <Field label="Category Name" required>
            <input
              type="text"
              required
              maxLength={50}
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. Childcare, Pets, Investments"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setCatModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              Create Category
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Expense"
        message={`Delete "${deleteTarget?.title}" (${formatCurrency(deleteTarget?.amountNum ?? 0, user.currency)})?`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
