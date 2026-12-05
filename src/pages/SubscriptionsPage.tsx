import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, CreditCard, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  addMonthsISO,
  daysBetweenISO,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  SUBSCRIPTION_CATEGORIES,
  sumMoney,
} from '../lib/finance.ts';
import type {
  SubscriptionPaymentRecord,
  SubscriptionRecord,
  UserProfile,
} from '../types/finance.ts';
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

interface SubscriptionsPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const SubscriptionsPage: React.FC<SubscriptionsPageProps> = ({ user, onDataChanged }) => {
  const [subs, setSubs] = useState<SubscriptionRecord[]>([]);
  const [payments, setPayments] = useState<SubscriptionPaymentRecord[]>([]);
  const [summary, setSummary] = useState({
    activeCount: 0,
    pausedCount: 0,
    cancelledCount: 0,
    monthlyTotal: 0,
    annualTotal: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [tab, setTab] = useState<'active' | 'paused' | 'cancelled' | 'leak-detector' | 'history'>('active');
  const [selectedLeakIds, setSelectedLeakIds] = useState<number[]>([]);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SubscriptionRecord | null>(null);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('');
  const [category, setCategory] = useState('Streaming');
  const [amount, setAmount] = useState('');
  const [billingCycle, setBillingCycle] = useState<'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly'>('monthly');
  const [startDate, setStartDate] = useState(getTodayISO());
  const [renewalDate, setRenewalDate] = useState(addMonthsISO(getTodayISO(), 1));
  const [paymentMethod, setPaymentMethod] = useState('Credit Card');
  const [status, setStatus] = useState<'active' | 'paused' | 'cancelled'>('active');
  const [lastUsedDate, setLastUsedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Usage date modal
  const [usageTarget, setUsageTarget] = useState<SubscriptionRecord | null>(null);
  const [usageDateInput, setUsageDateInput] = useState(getTodayISO());

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<SubscriptionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        subscriptions: SubscriptionRecord[];
        payments: SubscriptionPaymentRecord[];
        summary: typeof summary;
      }>('/api/subscriptions');
      setSubs(res.subscriptions);
      setPayments(res.payments);
      setSummary(res.summary);
    } catch (err: any) {
      setError(err?.message || 'Failed to load subscriptions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const today = getTodayISO();

  const leakAnalysis = useMemo(() => {
    const active = subs.filter((s) => s.status === 'active');
    const catCount = new Map<string, number>();
    for (const s of active) {
      catCount.set(s.category, (catCount.get(s.category) || 0) + 1);
    }

    return active.map((s) => {
      const daysSince = s.lastUsedDate ? daysBetweenISO(s.lastUsedDate, today) : null;
      const overlapCount = catCount.get(s.category) || 1;
      const flags: string[] = [];

      if (daysSince === null) {
        flags.push('Usage date not yet recorded — record last-used date to evaluate.');
      } else if (daysSince >= 30) {
        flags.push(`Last used ${daysSince} days ago (${formatDateDisplay(s.lastUsedDate, user.dateFormat)}).`);
      }

      if (overlapCount > 1) {
        flags.push(`Overlaps with ${overlapCount - 1} other active ${s.category} subscription${overlapCount - 1 === 1 ? '' : 's'}.`);
      }

      const priority: 'review' | 'overlap' | 'unverified' | 'healthy' =
        daysSince !== null && daysSince >= 30
          ? 'review'
          : overlapCount > 1
            ? 'overlap'
            : daysSince === null
              ? 'unverified'
              : 'healthy';

      return { ...s, daysSince, overlapCount, flags, priority };
    });
  }, [subs, today, user.dateFormat]);

  const simulatedAnnualSavings = useMemo(() => {
    return sumMoney(
      leakAnalysis.filter((item) => selectedLeakIds.includes(item.id)).map((item) => item.annualCost)
    );
  }, [leakAnalysis, selectedLeakIds]);

  const simulatedMonthlySavings = useMemo(() => {
    return sumMoney(
      leakAnalysis.filter((item) => selectedLeakIds.includes(item.id)).map((item) => item.monthlyCost)
    );
  }, [leakAnalysis, selectedLeakIds]);

  const filteredSubs = useMemo(() => {
    if (tab === 'active' || tab === 'paused' || tab === 'cancelled') {
      return subs.filter((s) => s.status === tab);
    }
    return subs;
  }, [subs, tab]);

  const subNameMap = useMemo(() => new Map(subs.map((s) => [s.id, s.name])), [subs]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setProvider('');
    setCategory('Streaming');
    setAmount('');
    setBillingCycle('monthly');
    setStartDate(today);
    setRenewalDate(addMonthsISO(today, 1));
    setPaymentMethod('Credit Card');
    setStatus('active');
    setLastUsedDate('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (s: SubscriptionRecord) => {
    setEditing(s);
    setName(s.name);
    setProvider(s.provider);
    setCategory(s.category);
    setAmount(String(s.amountNum));
    setBillingCycle(s.billingCycle);
    setStartDate(s.startDate);
    setRenewalDate(s.renewalDate);
    setPaymentMethod(s.paymentMethod);
    setStatus(s.status);
    setLastUsedDate(s.lastUsedDate || '');
    setNotes(s.notes);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name,
        provider,
        category,
        amount: Number(amount),
        billingCycle,
        startDate,
        renewalDate,
        paymentMethod,
        status,
        lastUsedDate: lastUsedDate.trim() ? lastUsedDate : null,
        notes,
      };
      if (editing) {
        await apiRequest(`/api/subscriptions/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Subscription updated.');
      } else {
        await apiRequest('/api/subscriptions', { method: 'POST', body: payload });
        setSuccess('Subscription added.');
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save subscription.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (s: SubscriptionRecord) => {
    setError(null);
    try {
      await apiRequest(`/api/subscriptions/${s.id}/record-payment`, {
        method: 'POST',
        body: { paidDate: today, paymentMethod: s.paymentMethod },
      });
      setSuccess(`Recorded renewal payment for ${s.name} and advanced next renewal date.`);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Could not record subscription payment.');
    }
  };

  const handleSaveUsageDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usageTarget) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/subscriptions/${usageTarget.id}/log-usage`, {
        method: 'POST',
        body: { lastUsedDate: usageDateInput },
      });
      setUsageTarget(null);
      setSuccess(`Recorded usage date for ${usageTarget.name}.`);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to log usage date.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/subscriptions/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Subscription deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete subscription.');
    } finally {
      setDeleting(false);
    }
  };

  const toggleLeakSelect = (id: number) => {
    setSelectedLeakIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Subscriptions"
        subtitle="Manage recurring memberships, track usage logs, and review potential subscription leaks."
        actions={
          <Button variant="primary" size="sm" onClick={openAdd}>
            <Plus className="w-3.5 h-3.5" />
            Add Subscription
          </Button>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Active Subscriptions</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {summary.activeCount}
          </p>
          <p className="mt-1 text-xs text-[#77776F]">
            {summary.pausedCount} paused · {summary.cancelledCount} cancelled
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Monthly Subscription Cost</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {formatCurrency(summary.monthlyTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Annual Subscription Cost</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(summary.annualTotal, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Flagged for Usage Review</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D2A65F]">
            {leakAnalysis.filter((l) => l.priority === 'review' || l.priority === 'overlap').length}
          </p>
          <p className="mt-1 text-xs text-[#77776F]">Based on recorded usage & overlaps</p>
        </Surface>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded w-fit">
        {(
          [
            ['active', `Active (${summary.activeCount})`],
            ['paused', `Paused (${summary.pausedCount})`],
            ['cancelled', `Cancelled (${summary.cancelledCount})`],
            ['leak-detector', 'Subscription Leak Detector'],
            ['history', 'Payment History'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
              tab === k ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Surface className="p-6 text-sm text-[#A5A49A]">Loading subscriptions...</Surface>
      ) : tab === 'leak-detector' ? (
        <div className="space-y-5">
          <Surface className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#F3F0E8]">Subscription Leak Detector</h2>
              <p className="text-xs text-[#A5A49A] max-w-2xl leading-relaxed">
                Evaluates active subscriptions strictly using your recorded last-used dates and overlapping service categories. Subscriptions without a logged usage date are marked unverified rather than assumed unused.
              </p>
            </div>
            <div className="bg-[#181916] border border-[#34352F] rounded px-4 py-3 shrink-0">
              <p className="text-[11px] text-[#77776F]">
                Estimated Savings ({selectedLeakIds.length} selected)
              </p>
              <p className="mt-1 text-lg font-mono tabular-nums font-semibold text-[#86A98B]">
                {formatCurrency(simulatedAnnualSavings, user.currency)}/yr
              </p>
              <p className="text-xs font-mono tabular-nums text-[#A5A49A]">
                {formatCurrency(simulatedMonthlySavings, user.currency)}/mo
              </p>
            </div>
          </Surface>

          {leakAnalysis.length === 0 ? (
            <EmptyState
              title="No active subscriptions to audit"
              description="Add recurring services and record your last-used dates to run leak detection."
              actionLabel="Add Subscription"
              onAction={openAdd}
            />
          ) : (
            <Surface className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                      <th className="py-3.5 px-4 w-10">Sim</th>
                      <th className="py-3.5 px-4">Subscription</th>
                      <th className="py-3.5 px-4">Last Used</th>
                      <th className="py-3.5 px-4">Assessment</th>
                      <th className="py-3.5 px-4 text-right">Annual Cost</th>
                      <th className="py-3.5 px-5 text-right">Log Usage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#34352F]/70 text-sm">
                    {leakAnalysis.map((item) => {
                      const statusLabel =
                        item.priority === 'review'
                          ? 'Review Recommended'
                          : item.priority === 'overlap'
                            ? 'Category Overlap'
                            : item.priority === 'unverified'
                              ? 'Unverified Usage'
                              : 'Actively Used';
                      const statusColor =
                        item.priority === 'review'
                          ? 'text-[#C77C75]'
                          : item.priority === 'overlap' || item.priority === 'unverified'
                            ? 'text-[#D2A65F]'
                            : 'text-[#86A98B]';

                      return (
                        <tr key={item.id} className="hover:bg-[#272823]/60">
                          <td className="py-3.5 px-4">
                            <input
                              type="checkbox"
                              checked={selectedLeakIds.includes(item.id)}
                              onChange={() => toggleLeakSelect(item.id)}
                              aria-label={`Include ${item.name} in cancellation savings estimate`}
                              className="accent-[#C6A66A] w-4 h-4 cursor-pointer"
                            />
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-[#F3F0E8]">{item.name}</p>
                            <p className="text-xs text-[#77776F]">
                              {item.provider} · {item.category}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#A5A49A] whitespace-nowrap">
                            {item.lastUsedDate ? (
                              <>
                                {formatDateDisplay(item.lastUsedDate, user.dateFormat)}
                                <span className="text-[#77776F] block">
                                  {item.daysSince} day{item.daysSince === 1 ? '' : 's'} ago
                                </span>
                              </>
                            ) : (
                              <span className="text-[#77776F]">Not recorded</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 max-w-md">
                            <p className={`text-xs font-medium ${statusColor}`}>{statusLabel}</p>
                            {item.flags.length > 0 ? (
                              <p className="text-xs text-[#A5A49A] mt-0.5">{item.flags.join(' ')}</p>
                            ) : (
                              <p className="text-xs text-[#77776F] mt-0.5">Recent usage confirmed.</p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#D8C69E] whitespace-nowrap">
                            {formatCurrency(item.annualCost, user.currency)}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setUsageTarget(item);
                                setUsageDateInput(item.lastUsedDate || today);
                              }}
                            >
                              <CalendarCheck className="w-3.5 h-3.5" />
                              Log Usage
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Surface>
          )}
        </div>
      ) : tab === 'history' ? (
        <Surface className="overflow-hidden">
          {payments.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No subscription payments recorded yet"
                description="Use 'Record Renewal' on any active subscription to maintain your billing history."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                    <th className="py-3.5 px-5">Paid Date</th>
                    <th className="py-3.5 px-4">Subscription</th>
                    <th className="py-3.5 px-4">Method</th>
                    <th className="py-3.5 px-4">Notes</th>
                    <th className="py-3.5 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#34352F]/70 text-sm">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#A5A49A]">
                        {formatDateDisplay(p.paidDate, user.dateFormat)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#F3F0E8]">
                        {subNameMap.get(p.subscriptionId) || `Subscription #${p.subscriptionId}`}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#A5A49A]">{p.paymentMethod}</td>
                      <td className="py-3.5 px-4 text-xs text-[#77776F]">{p.notes || '—'}</td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-[#F3F0E8]">
                        {formatCurrency(p.amountNum, user.currency, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : filteredSubs.length === 0 ? (
        <EmptyState
          title={`No ${tab} subscriptions`}
          description="Record recurring streaming, cloud, internet, or software memberships here."
          actionLabel="Add Subscription"
          onAction={openAdd}
        />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Service</th>
                  <th className="py-3.5 px-4">Cycle · Method</th>
                  <th className="py-3.5 px-4">Next Renewal</th>
                  <th className="py-3.5 px-4">Last Used</th>
                  <th className="py-3.5 px-4 text-right">Charge / Annual</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {filteredSubs.map((s) => (
                  <tr key={s.id} className="hover:bg-[#272823]/60 transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-[#F3F0E8]">{s.name}</p>
                      <p className="text-xs text-[#77776F]">
                        {s.provider} · {s.category}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#A5A49A] capitalize whitespace-nowrap">
                      {s.billingCycle} · {s.paymentMethod}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#D8C69E] whitespace-nowrap">
                      {formatDateDisplay(s.renewalDate, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#A5A49A] whitespace-nowrap">
                      {s.lastUsedDate ? formatDateDisplay(s.lastUsedDate, user.dateFormat) : 'Unrecorded'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <p className="font-medium text-[#F3F0E8]">{formatCurrency(s.amountNum, user.currency)}</p>
                      <p className="text-xs text-[#77776F]">
                        {formatCurrency(s.annualCost, user.currency)}/yr
                      </p>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {s.status === 'active' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRecordPayment(s)}
                              title="Record renewal payment"
                              className="p-1.5 text-[#86A98B] hover:bg-[#272823] rounded cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setUsageTarget(s);
                                setUsageDateInput(s.lastUsedDate || today);
                              }}
                              title="Log last used date"
                              className="p-1.5 text-[#C6A66A] hover:bg-[#272823] rounded cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          aria-label={`Edit ${s.name}`}
                          className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          aria-label={`Delete ${s.name}`}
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
        </Surface>
      )}

      {/* Add/Edit Subscription Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Subscription' : 'Add Subscription'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Subscription Name" required>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Netflix Ultra HD"
                className={inputClass}
              />
            </Field>
            <Field label="Provider" required>
              <input
                type="text"
                required
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="e.g. Netflix"
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
            <Field label="Billing Cycle" required>
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as any)}
                className={inputClass}
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half-yearly">Half-yearly</option>
                <option value="yearly">Yearly</option>
              </select>
            </Field>
            <Field label="Category" required>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {SUBSCRIPTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Start Date" required>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Next Renewal Date" required>
              <input
                type="date"
                required
                value={renewalDate}
                onChange={(e) => setRenewalDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
            <Field label="Status" required>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                className={inputClass}
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </Field>
            <Field label="Last Used Date" hint="Optional for Leak Detector">
              <input
                type="date"
                value={lastUsedDate}
                onChange={(e) => setLastUsedDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Notes">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Subscription' : 'Save Subscription'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Usage Modal */}
      <Modal
        open={Boolean(usageTarget)}
        title={`Record Last Used Date — ${usageTarget?.name || ''}`}
        onClose={() => setUsageTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveUsageDate} className="space-y-4">
          <Field label="Date Last Used" required>
            <input
              type="date"
              required
              max={today}
              value={usageDateInput}
              onChange={(e) => setUsageDateInput(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setUsageTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              Save Usage Date
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Subscription"
        message={`Delete "${deleteTarget?.name}" and its associated payment history?`}
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
