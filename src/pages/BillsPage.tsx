import React, { useEffect, useMemo, useState } from 'react';
import { BellPlus, CheckCircle2, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  BILL_CATEGORIES,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  sumMoney,
} from '../lib/finance.ts';
import type { BillRecord, ReminderRecord, UserProfile } from '../types/finance.ts';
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

interface BillsPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const BillsPage: React.FC<BillsPageProps> = ({ user, onDataChanged }) => {
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'overdue' | 'paid'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Bill modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BillRecord | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Electricity');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(getTodayISO());
  const [isRecurring, setIsRecurring] = useState(true);
  const [recurrence, setRecurrence] = useState<'monthly' | 'quarterly' | 'yearly' | 'one-time'>('monthly');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Mark paid modal
  const [payTarget, setPayTarget] = useState<BillRecord | null>(null);
  const [paidDate, setPaidDate] = useState(getTodayISO());
  const [alsoRecordExpense, setAlsoRecordExpense] = useState(true);

  // Custom reminder modal
  const [remModalOpen, setRemModalOpen] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remAmount, setRemAmount] = useState('');
  const [remDueDate, setRemDueDate] = useState(getTodayISO());
  const [remNotes, setRemNotes] = useState('');

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<BillRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ bills: BillRecord[]; reminders: ReminderRecord[] }>('/api/bills');
      setBills(res.bills);
      setReminders(res.reminders.filter((r) => r.sourceType === 'custom'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load bills.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return bills;
    return bills.filter((b) => b.status === statusFilter);
  }, [bills, statusFilter]);

  const upcomingTotal = sumMoney(bills.filter((b) => b.status === 'upcoming').map((b) => b.amountNum));
  const overdueTotal = sumMoney(bills.filter((b) => b.status === 'overdue').map((b) => b.amountNum));
  const paidTotal = sumMoney(bills.filter((b) => b.status === 'paid').map((b) => b.amountNum));

  const openAdd = () => {
    setEditing(null);
    setTitle('');
    setCategory('Electricity');
    setAmount('');
    setDueDate(getTodayISO());
    setIsRecurring(true);
    setRecurrence('monthly');
    setPaymentMethod('UPI');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (b: BillRecord) => {
    setEditing(b);
    setTitle(b.title);
    setCategory(b.category);
    setAmount(String(b.amountNum));
    setDueDate(b.dueDate);
    setIsRecurring(b.isRecurring);
    setRecurrence(b.recurrence);
    setPaymentMethod(b.paymentMethod);
    setNotes(b.notes);
    setModalOpen(true);
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        title,
        category,
        amount: Number(amount),
        dueDate,
        isRecurring,
        recurrence: isRecurring ? recurrence : 'one-time',
        status: editing ? editing.status : 'upcoming',
        paymentMethod,
        notes,
      };
      if (editing) {
        await apiRequest(`/api/bills/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Bill updated.');
      } else {
        await apiRequest('/api/bills', { method: 'POST', body: payload });
        setSuccess('Bill scheduled.');
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save bill.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/bills/${payTarget.id}/mark-paid`, {
        method: 'POST',
        body: { paidDate, recordExpense: alsoRecordExpense },
      });
      setPayTarget(null);
      setSuccess(
        payTarget.isRecurring
          ? 'Bill marked as paid and next recurring bill cycle scheduled.'
          : 'Bill marked as paid.'
      );
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update bill status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/reminders', {
        method: 'POST',
        body: {
          title: remTitle,
          amount: Number(remAmount) || 0,
          dueDate: remDueDate,
          notes: remNotes,
        },
      });
      setRemModalOpen(false);
      setRemTitle('');
      setRemAmount('');
      setRemNotes('');
      setSuccess('Custom payment reminder created.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Could not create reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleReminder = async (r: ReminderRecord) => {
    try {
      const nextStatus = r.status === 'completed' ? 'upcoming' : 'completed';
      await apiRequest(`/api/reminders/${r.id}`, { method: 'PUT', body: { status: nextStatus } });
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update reminder.');
    }
  };

  const handleDeleteReminder = async (id: number) => {
    try {
      await apiRequest(`/api/reminders/${id}`, { method: 'DELETE' });
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete reminder.');
    }
  };

  const handleDeleteBill = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/bills/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Bill deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete bill.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Bills & Payments"
        subtitle="Manage utility bills, rent, credit card statements, and custom recurring payment reminders."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRemModalOpen(true)}>
              <BellPlus className="w-3.5 h-3.5" />
              Custom Reminder
            </Button>
            <Button variant="primary" size="sm" onClick={openAdd}>
              <Plus className="w-3.5 h-3.5" />
              Add Bill
            </Button>
          </>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Upcoming Bills</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D2A65F]">
            {formatCurrency(upcomingTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Overdue Bills</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#C77C75]">
            {formatCurrency(overdueTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Settled Bills</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#86A98B]">
            {formatCurrency(paidTotal, user.currency)}
          </p>
        </Surface>
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded w-fit">
        {(['all', 'upcoming', 'overdue', 'paid'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded capitalize cursor-pointer ${
              statusFilter === st ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#A5A49A]">Loading bills...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No bills match this filter"
              description="Add recurring electricity, internet, rent, or credit card bills to track due dates."
              actionLabel="Add Bill"
              onAction={openAdd}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Due Date</th>
                  <th className="py-3.5 px-4">Bill Title</th>
                  <th className="py-3.5 px-4">Category · Cadence</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-[#272823]/60">
                    <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#A5A49A] whitespace-nowrap">
                      {formatDateDisplay(b.dueDate, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#F3F0E8]">{b.title}</p>
                      {b.notes && <p className="text-xs text-[#77776F]">{b.notes}</p>}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#A5A49A] capitalize whitespace-nowrap">
                      {b.category} · {b.recurrence}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          b.status === 'paid'
                            ? 'text-[#86A98B]'
                            : b.status === 'overdue'
                              ? 'text-[#C77C75] font-medium'
                              : 'text-[#D2A65F]'
                        }
                      >
                        {b.status === 'paid' ? 'Paid' : b.status === 'overdue' ? 'Overdue' : 'Upcoming'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#F3F0E8] whitespace-nowrap">
                      {formatCurrency(b.amountNum, user.currency, true)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {b.status !== 'paid' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setPayTarget(b);
                              setPaidDate(getTodayISO());
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#86A98B]" />
                            Mark Paid
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(b)}
                          aria-label={`Edit ${b.title}`}
                          className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(b)}
                          aria-label={`Delete ${b.title}`}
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

      {/* Custom Payment Reminders */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#34352F] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">Custom Payment Reminders</h2>
            <p className="text-xs text-[#77776F]">Duplicate reminders for the same payment and date are automatically prevented</p>
          </div>
        </div>
        {reminders.length === 0 ? (
          <div className="p-5 text-xs text-[#A5A49A]">No custom payment reminders configured.</div>
        ) : (
          <div className="divide-y divide-[#34352F]/70">
            {reminders.map((r) => (
              <div key={r.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className={`text-sm font-medium ${r.status === 'completed' ? 'line-through text-[#77776F]' : 'text-[#F3F0E8]'}`}>
                    {r.title}
                  </p>
                  <p className="text-xs text-[#77776F] mt-0.5 font-mono tabular-nums">
                    Due {formatDateDisplay(r.dueDate, user.dateFormat)}
                    {r.amountNum > 0 && ` · ${formatCurrency(r.amountNum, user.currency)}`}
                    {r.notes && ` · ${r.notes}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => handleToggleReminder(r)}>
                    {r.status === 'completed' ? 'Reopen' : 'Mark Done'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleDeleteReminder(r.id)}
                    aria-label={`Delete reminder ${r.title}`}
                    className="p-1.5 text-[#A5A49A] hover:text-[#C77C75] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Surface>

      {/* Add/Edit Bill Modal */}
      <Modal open={modalOpen} title={editing ? 'Edit Bill' : 'Add Bill'} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSaveBill} className="space-y-4">
          <Field label="Bill Title" required>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. BESCOM Electricity Bill"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" required>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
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
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Due Date" required>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Payment Method">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <label className="inline-flex items-center gap-2 text-sm text-[#F3F0E8] cursor-pointer">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="accent-[#C6A66A] w-4 h-4"
              />
              Recurring bill
            </label>
            {isRecurring && (
              <Field label="Recurrence">
                <select
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value as any)}
                  className={inputClass}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </Field>
            )}
          </div>
          <Field label="Notes">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional consumer ID or account note"
              className={inputClass}
            />
          </Field>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Bill' : 'Save Bill'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mark Paid Modal */}
      <Modal
        open={Boolean(payTarget)}
        title={`Settle Bill — ${payTarget?.title || ''}`}
        onClose={() => setPayTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleMarkPaid} className="space-y-4">
          <p className="text-sm text-[#A5A49A]">
            Confirm payment of{' '}
            <span className="font-mono tabular-nums text-[#F3F0E8]">
              {formatCurrency(payTarget?.amountNum ?? 0, user.currency, true)}
            </span>
            .
          </p>
          <Field label="Date Paid" required>
            <input
              type="date"
              required
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-[#A5A49A] cursor-pointer">
            <input
              type="checkbox"
              checked={alsoRecordExpense}
              onChange={(e) => setAlsoRecordExpense(e.target.checked)}
              className="accent-[#C6A66A] w-4 h-4"
            />
            Also log this settlement in the Expenses ledger
          </label>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Recording...' : 'Mark Paid'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Custom Reminder Modal */}
      <Modal
        open={remModalOpen}
        title="Create Custom Payment Reminder"
        onClose={() => setRemModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateReminder} className="space-y-4">
          <Field label="Payment Title" required>
            <input
              type="text"
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="e.g. Quarterly Advance Tax"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={`Estimated Amount (${user.currency})`}>
              <input
                type="number"
                min="0"
                step="0.01"
                value={remAmount}
                onChange={(e) => setRemAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Due Date" required>
              <input
                type="date"
                required
                value={remDueDate}
                onChange={(e) => setRemDueDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Notes">
            <input
              type="text"
              value={remNotes}
              onChange={(e) => setRemNotes(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setRemModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              Save Reminder
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Bill"
        message={`Delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteBill}
      />
    </div>
  );
};
