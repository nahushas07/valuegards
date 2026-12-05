import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  sumMoney,
} from '../lib/finance.ts';
import type { CategoryRecord, ExpenseRecord, IncomeRecord, UserProfile } from '../types/finance.ts';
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

interface TransactionsPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

interface UnifiedTx {
  uid: string;
  id: number;
  type: 'income' | 'expense';
  title: string;
  category: string;
  date: string;
  amount: number;
  paymentMethod: string;
  notes: string;
}

export const TransactionsPage: React.FC<TransactionsPageProps> = ({ user, onDataChanged }) => {
  const [incomeList, setIncomeList] = useState<IncomeRecord[]>([]);
  const [expenseList, setExpenseList] = useState<ExpenseRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UnifiedTx | null>(null);
  const [formType, setFormType] = useState<'income' | 'expense'>('expense');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [date, setDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<UnifiedTx | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [incRes, expRes, catRes] = await Promise.all([
        apiRequest<{ records: IncomeRecord[] }>('/api/income'),
        apiRequest<{ records: ExpenseRecord[] }>('/api/expenses'),
        apiRequest<{ categories: CategoryRecord[] }>('/api/categories'),
      ]);
      setIncomeList(incRes.records);
      setExpenseList(expRes.records);
      setCategories(catRes.categories);
    } catch (err: any) {
      setError(err?.message || 'Failed to load transactions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const allTransactions = useMemo<UnifiedTx[]>(() => {
    const combined: UnifiedTx[] = [
      ...incomeList.map((i) => ({
        uid: `income-${i.id}`,
        id: i.id,
        type: 'income' as const,
        title: i.title,
        category: i.category,
        date: i.dateReceived,
        amount: i.amountNum,
        paymentMethod: i.paymentMethod,
        notes: i.description,
      })),
      ...expenseList.map((e) => ({
        uid: `expense-${e.id}`,
        id: e.id,
        type: 'expense' as const,
        title: e.title,
        category: e.category,
        date: e.date,
        amount: e.amountNum,
        paymentMethod: e.paymentMethod,
        notes: e.notes,
      })),
    ];
    return combined;
  }, [incomeList, expenseList]);

  const allCategoryNames = useMemo(() => {
    const set = new Set<string>([
      ...DEFAULT_INCOME_CATEGORIES,
      ...DEFAULT_EXPENSE_CATEGORIES,
      ...categories.map((c) => c.name),
      ...allTransactions.map((t) => t.category),
    ]);
    return Array.from(set).sort();
  }, [categories, allTransactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allTransactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (startDate && t.date < startDate) return false;
      if (endDate && t.date > endDate) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.category.toLowerCase().includes(q) &&
        !t.paymentMethod.toLowerCase().includes(q) &&
        !t.notes.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'date_asc') return a.date.localeCompare(b.date);
      if (sortBy === 'amount_desc') return b.amount - a.amount;
      if (sortBy === 'amount_asc') return a.amount - b.amount;
      return b.date.localeCompare(a.date);
    });
    return list;
  }, [allTransactions, typeFilter, categoryFilter, startDate, endDate, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const filteredInflow = sumMoney(filtered.filter((t) => t.type === 'income').map((t) => t.amount));
  const filteredOutflow = sumMoney(filtered.filter((t) => t.type === 'expense').map((t) => t.amount));

  const openCreate = (kind: 'income' | 'expense') => {
    setEditing(null);
    setFormType(kind);
    setTitle('');
    setAmount('');
    setCategory(kind === 'income' ? 'Salary' : 'Food');
    setDate(getTodayISO());
    setPaymentMethod(kind === 'income' ? 'Bank Transfer' : 'UPI');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (tx: UnifiedTx) => {
    setEditing(tx);
    setFormType(tx.type);
    setTitle(tx.title);
    setAmount(String(tx.amount));
    setCategory(tx.category);
    setDate(tx.date);
    setPaymentMethod(tx.paymentMethod);
    setNotes(tx.notes);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const endpoint = formType === 'income' ? '/api/income' : '/api/expenses';
      const payload =
        formType === 'income'
          ? { title, amount: Number(amount), category, dateReceived: date, paymentMethod, description: notes }
          : { title, amount: Number(amount), category, date, paymentMethod, notes };

      if (editing) {
        await apiRequest(`${endpoint}/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Transaction updated.');
      } else {
        await apiRequest(endpoint, { method: 'POST', body: payload });
        setSuccess(`${formType === 'income' ? 'Income' : 'Expense'} recorded.`);
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to save transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpoint = deleteTarget.type === 'income' ? '/api/income' : '/api/expenses';
      await apiRequest(`${endpoint}/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Transaction deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete transaction.');
    } finally {
      setDeleting(false);
    }
  };

  const formCategories = useMemo(() => {
    const defaults = formType === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
    const custom = categories.filter((c) => c.type === formType).map((c) => c.name);
    return Array.from(new Set([...defaults, ...custom]));
  }, [formType, categories]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Transactions"
        subtitle="Unified ledger of all recorded income inflows and daily expenses."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => openCreate('income')}>
              <Plus className="w-3.5 h-3.5" />
              Add Income
            </Button>
            <Button variant="primary" size="sm" onClick={() => openCreate('expense')}>
              <Plus className="w-3.5 h-3.5" />
              Add Expense
            </Button>
          </>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-4">
          <p className="text-xs text-[#A5A49A]">Filtered Inflows</p>
          <p className="mt-1.5 text-xl font-mono tabular-nums font-semibold text-[#86A98B]">
            +{formatCurrency(filteredInflow, user.currency)}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#A5A49A]">Filtered Outflows</p>
          <p className="mt-1.5 text-xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            -{formatCurrency(filteredOutflow, user.currency)}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#A5A49A]">Net Filtered Cashflow</p>
          <p
            className={`mt-1.5 text-xl font-mono tabular-nums font-semibold ${
              filteredInflow - filteredOutflow >= 0 ? 'text-[#D8C69E]' : 'text-[#C77C75]'
            }`}
          >
            {formatCurrency(filteredInflow - filteredOutflow, user.currency)}
          </p>
        </Surface>
      </div>

      {/* Filters toolbar */}
      <Surface className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="xl:col-span-2 relative">
            <Search className="w-4 h-4 text-[#77776F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, category, method, notes..."
              className={`${inputClass} pl-9`}
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'all' | 'income' | 'expense');
              setPage(1);
            }}
            className={inputClass}
            aria-label="Filter by type"
          >
            <option value="all">All Types</option>
            <option value="income">Income Only</option>
            <option value="expense">Expenses Only</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className={inputClass}
            aria-label="Filter by category"
          >
            <option value="All">All Categories</option>
            {allCategoryNames.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className={inputClass}
            aria-label="Start date"
          />

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className={inputClass}
            aria-label="Sort transactions"
          >
            <option value="date_desc">Newest First</option>
            <option value="date_asc">Oldest First</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>
        </div>

        {(search || typeFilter !== 'all' || categoryFilter !== 'All' || startDate || endDate) && (
          <div className="mt-3 flex items-center justify-between text-xs text-[#A5A49A]">
            <span>Showing {filtered.length} matching records</span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
                setCategoryFilter('All');
                setStartDate('');
                setEndDate('');
                setPage(1);
              }}
              className="text-[#C6A66A] hover:text-[#D8C69E] cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}
      </Surface>

      {/* Transactions table */}
      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#A5A49A]">Loading ledger...</div>
        ) : paginated.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching transactions"
              description="Record an income or expense entry, or adjust your active filters."
              actionLabel="Record Expense"
              onAction={() => openCreate('expense')}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                    <th className="py-3.5 px-5">Date</th>
                    <th className="py-3.5 px-4">Title</th>
                    <th className="py-3.5 px-4">Type · Category</th>
                    <th className="py-3.5 px-4">Payment Method</th>
                    <th className="py-3.5 px-4 text-right">Amount</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#34352F]/70 text-sm">
                  {paginated.map((tx) => (
                    <tr key={tx.uid} className="hover:bg-[#272823]/60 transition-colors">
                      <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#A5A49A] whitespace-nowrap">
                        {formatDateDisplay(tx.date, user.dateFormat)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#F3F0E8]">{tx.title}</p>
                        {tx.notes && <p className="text-xs text-[#77776F] truncate max-w-xs">{tx.notes}</p>}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#A5A49A] whitespace-nowrap">
                        <span className={tx.type === 'income' ? 'text-[#86A98B]' : 'text-[#D8C69E]'}>
                          {tx.type === 'income' ? 'Income' : 'Expense'}
                        </span>
                        <span className="mx-1.5 text-[#77776F]">·</span>
                        <span>{tx.category}</span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#A5A49A] whitespace-nowrap">
                        {tx.paymentMethod}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          tx.type === 'income' ? 'text-[#86A98B]' : 'text-[#F3F0E8]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 justify-end">
                          {tx.type === 'income' ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 text-[#A5A49A]" />
                          )}
                          {tx.type === 'income' ? '+' : '-'}
                          {formatCurrency(tx.amount, user.currency, true)}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(tx)}
                            aria-label={`Edit ${tx.title}`}
                            className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(tx)}
                            aria-label={`Delete ${tx.title}`}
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

            {totalPages > 1 && (
              <div className="px-5 py-3.5 border-t border-[#34352F] flex items-center justify-between text-xs text-[#A5A49A]">
                <span className="font-mono tabular-nums">
                  Page {page} of {totalPages} ({filtered.length} entries)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Surface>

      {/* Add / Edit Transaction Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit ${formType === 'income' ? 'Income' : 'Expense'}` : `Record ${formType === 'income' ? 'Income' : 'Expense'}`}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editing && (
            <div className="flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded">
              <button
                type="button"
                onClick={() => {
                  setFormType('expense');
                  setCategory('Food');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  formType === 'expense' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A]'
                }`}
              >
                Expense
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormType('income');
                  setCategory('Salary');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  formType === 'income' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A]'
                }`}
              >
                Income
              </button>
            </div>
          )}

          <Field label="Title" required>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={formType === 'income' ? 'e.g. Monthly Salary' : 'e.g. Grocery Order'}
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
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={inputClass}
              >
                {formCategories.map((c) => (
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
              placeholder="Optional reference details"
              className={inputClass}
            />
          </Field>

          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Save Record'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Transaction"
        message={`Permanently delete "${deleteTarget?.title}"? This updates all balances and reports immediately.`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
