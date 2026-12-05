import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  DEFAULT_INCOME_CATEGORIES,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  sumMoney,
} from '../lib/finance.ts';
import type { CategoryRecord, IncomeRecord, UserProfile } from '../types/finance.ts';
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

interface IncomePageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const IncomePage: React.FC<IncomePageProps> = ({ user, onDataChanged }) => {
  const [records, setRecords] = useState<IncomeRecord[]>([]);
  const [monthlyTotal, setMonthlyTotal] = useState(0);
  const [annualTotal, setAnnualTotal] = useState(0);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<IncomeRecord | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Salary');
  const [dateReceived, setDateReceived] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<IncomeRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [incRes, catRes] = await Promise.all([
        apiRequest<{ records: IncomeRecord[]; monthlyTotal: number; annualTotal: number }>('/api/income'),
        apiRequest<{ categories: CategoryRecord[] }>('/api/categories'),
      ]);
      setRecords(incRes.records);
      setMonthlyTotal(incRes.monthlyTotal);
      setAnnualTotal(incRes.annualTotal);
      setCategories(catRes.categories.filter((c) => c.type === 'income'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load income records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set([...DEFAULT_INCOME_CATEGORIES, ...categories.map((c) => c.name)]));
  }, [categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;
      if (startDate && r.dateReceived < startDate) return false;
      if (endDate && r.dateReceived > endDate) return false;
      if (
        q &&
        !r.title.toLowerCase().includes(q) &&
        !r.category.toLowerCase().includes(q) &&
        !r.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [records, categoryFilter, startDate, endDate, search]);

  const filteredSum = sumMoney(filtered.map((r) => r.amountNum));

  const openAdd = () => {
    setEditing(null);
    setTitle('');
    setAmount('');
    setCategory('Salary');
    setDateReceived(getTodayISO());
    setPaymentMethod('Bank Transfer');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (rec: IncomeRecord) => {
    setEditing(rec);
    setTitle(rec.title);
    setAmount(String(rec.amountNum));
    setCategory(rec.category);
    setDateReceived(rec.dateReceived);
    setPaymentMethod(rec.paymentMethod);
    setDescription(rec.description);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        title,
        amount: Number(amount),
        category,
        dateReceived,
        paymentMethod,
        description,
      };
      if (editing) {
        await apiRequest(`/api/income/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Income record updated.');
      } else {
        await apiRequest('/api/income', { method: 'POST', body: payload });
        setSuccess('Income record added.');
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save income.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/income/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Income record deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete income.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Income"
        subtitle="Record salary, freelancing, business revenue, dividends, and other income streams."
        actions={
          <Button variant="primary" size="sm" onClick={openAdd}>
            <Plus className="w-3.5 h-3.5" />
            Add Income
          </Button>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Current Month Income</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#86A98B]">
            {formatCurrency(monthlyTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Year-to-Date Income</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {formatCurrency(annualTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Filtered Selection Total</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(filteredSum, user.currency)}
          </p>
        </Surface>
      </div>

      <Surface className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#77776F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search income records..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={inputClass}
            aria-label="Filter income by category"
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
            aria-label="From date"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
            aria-label="To date"
          />
        </div>
      </Surface>

      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#A5A49A]">Loading income ledger...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No income records found"
              description="Add your salary, consulting income, or investment payouts to calculate cashflow and savings rates."
              actionLabel="Add Income"
              onAction={openAdd}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Date Received</th>
                  <th className="py-3.5 px-4">Title</th>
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
                      {formatDateDisplay(rec.dateReceived, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#F3F0E8]">{rec.title}</p>
                      {rec.description && (
                        <p className="text-xs text-[#77776F] truncate max-w-sm">{rec.description}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#D8C69E] whitespace-nowrap">{rec.category}</td>
                    <td className="py-3.5 px-4 text-xs text-[#A5A49A] whitespace-nowrap">{rec.paymentMethod}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#86A98B] whitespace-nowrap">
                      +{formatCurrency(rec.amountNum, user.currency, true)}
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
        )}
      </Surface>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Income Record' : 'Add Income Record'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Title" required>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monthly Salary"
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
            <Field label="Date Received" required>
              <input
                type="date"
                required
                value={dateReceived}
                onChange={(e) => setDateReceived(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" required>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={inputClass}
              >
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
          <Field label="Description">
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              className={inputClass}
            />
          </Field>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Income' : 'Save Income'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Income Record"
        message={`Delete "${deleteTarget?.title}" (${formatCurrency(deleteTarget?.amountNum ?? 0, user.currency)})?`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
