import React, { useEffect, useState } from 'react';
import { Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  addMonthsISO,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  PAYMENT_METHODS,
  sumMoney,
} from '../lib/finance.ts';
import type { SavingsGoalRecord, UserProfile } from '../types/finance.ts';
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

interface GoalsPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const GoalsPage: React.FC<GoalsPageProps> = ({ user, onDataChanged }) => {
  const [goals, setGoals] = useState<SavingsGoalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SavingsGoalRecord | null>(null);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [targetDate, setTargetDate] = useState(addMonthsISO(getTodayISO(), 12));
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [contribGoal, setContribGoal] = useState<SavingsGoalRecord | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribDate, setContribDate] = useState(getTodayISO());
  const [contribMethod, setContribMethod] = useState('Bank Transfer');
  const [contribNotes, setContribNotes] = useState('');

  const [expandedGoalId, setExpandedGoalId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavingsGoalRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ goals: SavingsGoalRecord[] }>('/api/goals');
      setGoals(res.goals);
    } catch (err: any) {
      setError(err?.message || 'Failed to load savings goals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const totalSaved = sumMoney(goals.map((g) => g.currentNum));
  const totalTarget = sumMoney(goals.map((g) => g.targetNum));
  const totalMonthlyNeeded = sumMoney(goals.filter((g) => g.status === 'active').map((g) => g.requiredMonthlySavings));

  const openAdd = () => {
    setEditing(null);
    setName('');
    setTargetAmount('');
    setCurrentAmount('0');
    setTargetDate(addMonthsISO(getTodayISO(), 12));
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (g: SavingsGoalRecord) => {
    setEditing(g);
    setName(g.name);
    setTargetAmount(String(g.targetNum));
    setCurrentAmount(String(g.currentNum));
    setTargetDate(g.targetDate);
    setDescription(g.description);
    setModalOpen(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name,
        targetAmount: Number(targetAmount),
        currentAmount: Number(currentAmount) || 0,
        targetDate,
        description,
      };
      if (editing) {
        await apiRequest(`/api/goals/${editing.id}`, { method: 'PUT', body: payload });
        setSuccess('Savings goal updated.');
      } else {
        await apiRequest('/api/goals', { method: 'POST', body: payload });
        setSuccess('Savings goal created.');
      }
      setModalOpen(false);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save savings goal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/goals/${contribGoal.id}/contribute`, {
        method: 'POST',
        body: {
          amount: Number(contribAmount),
          contributionDate: contribDate,
          paymentMethod: contribMethod,
          notes: contribNotes,
        },
      });
      setContribGoal(null);
      setContribAmount('');
      setContribNotes('');
      setSuccess(`Contribution added to ${contribGoal.name}.`);
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to add contribution.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/goals/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Savings goal removed.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete savings goal.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Savings Goals"
        subtitle="Track reserves, log contributions, and monitor required monthly savings toward target dates."
        actions={
          <Button variant="primary" size="sm" onClick={openAdd}>
            <Plus className="w-3.5 h-3.5" />
            Create Goal
          </Button>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Total Saved Across Goals</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#86A98B]">
            {formatCurrency(totalSaved, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Combined Target Corpus</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D8C69E]">
            {formatCurrency(totalTarget, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Est. Monthly Savings Required</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(totalMonthlyNeeded, user.currency)}/mo
          </p>
        </Surface>
      </div>

      {loading ? (
        <Surface className="p-6 text-sm text-[#A5A49A]">Loading savings goals...</Surface>
      ) : goals.length === 0 ? (
        <EmptyState
          title="No savings goals created"
          description="Set targets for an emergency fund, education, hardware, travel, or long-term personal reserves."
          actionLabel="Create Goal"
          onAction={openAdd}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {goals.map((g) => {
            const expanded = expandedGoalId === g.id;
            return (
              <Surface key={g.id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#F3F0E8]">{g.name}</h3>
                    <p className="text-xs text-[#A5A49A] mt-0.5">
                      Target {formatDateDisplay(g.targetDate, user.dateFormat)} ·{' '}
                      <span className={g.status === 'completed' ? 'text-[#86A98B]' : 'text-[#D8C69E]'}>
                        {g.status === 'completed' ? 'Completed' : `${g.progressPct}% funded`}
                      </span>
                    </p>
                    {g.description && <p className="text-xs text-[#77776F] mt-1">{g.description}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(g)}
                      aria-label={`Edit ${g.name}`}
                      className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(g)}
                      aria-label={`Delete ${g.name}`}
                      className="p-1.5 text-[#A5A49A] hover:text-[#C77C75] hover:bg-[#272823] rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="h-2 bg-[#181916] rounded overflow-hidden">
                  <div className="h-full bg-[#86A98B]" style={{ width: `${g.progressPct}%` }} />
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs pt-2 border-t border-[#34352F]/70">
                  <div>
                    <p className="text-[#77776F]">Saved</p>
                    <p className="mt-0.5 font-mono tabular-nums font-medium text-[#86A98B]">
                      {formatCurrency(g.currentNum, user.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77776F]">Remaining</p>
                    <p className="mt-0.5 font-mono tabular-nums font-medium text-[#F3F0E8]">
                      {formatCurrency(g.remaining, user.currency)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[#77776F]">Est. Monthly Need</p>
                    <p className="mt-0.5 font-mono tabular-nums font-medium text-[#D8C69E]">
                      {g.remaining > 0
                        ? `${formatCurrency(g.requiredMonthlySavings, user.currency)}/mo`
                        : 'Goal met'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setExpandedGoalId(expanded ? null : g.id)}
                    className="text-xs text-[#A5A49A] hover:text-[#F3F0E8] cursor-pointer"
                  >
                    {expanded
                      ? 'Hide contribution history'
                      : `Contribution history (${g.contributions.length})`}
                  </button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setContribGoal(g);
                      setContribDate(getTodayISO());
                    }}
                  >
                    <PiggyBank className="w-3.5 h-3.5 text-[#C6A66A]" />
                    Add Contribution
                  </Button>
                </div>

                {expanded && (
                  <div className="pt-3 border-t border-[#34352F] space-y-2">
                    {g.contributions.length === 0 ? (
                      <p className="text-xs text-[#77776F]">No contributions logged yet.</p>
                    ) : (
                      g.contributions.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between text-xs py-1.5 border-b border-[#34352F]/40 last:border-none"
                        >
                          <div>
                            <span className="font-mono tabular-nums text-[#A5A49A]">
                              {formatDateDisplay(c.contributionDate, user.dateFormat)}
                            </span>
                            <span className="mx-1.5 text-[#77776F]">·</span>
                            <span className="text-[#77776F]">{c.notes || c.paymentMethod}</span>
                          </div>
                          <span className="font-mono tabular-nums text-[#86A98B]">
                            +{formatCurrency(c.amountNum, user.currency)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      )}

      {/* Create/Edit Goal Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Savings Goal' : 'Create Savings Goal'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <Field label="Goal Name" required>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Six-Month Emergency Fund"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={`Target Amount (${user.currency})`} required>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label={`Current Saved Amount (${user.currency})`} required>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={currentAmount}
                onChange={(e) => setCurrentAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <Field label="Target Date" required>
            <input
              type="date"
              required
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Description">
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose or holding account notes"
              className={inputClass}
            />
          </Field>
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editing ? 'Update Goal' : 'Create Goal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Contribution Modal */}
      <Modal
        open={Boolean(contribGoal)}
        title={`Add Contribution — ${contribGoal?.name || ''}`}
        onClose={() => setContribGoal(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAddContribution} className="space-y-4">
          <Field label={`Contribution Amount (${user.currency})`} required>
            <input
              type="number"
              required
              min="1"
              step="0.01"
              value={contribAmount}
              onChange={(e) => setContribAmount(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date" required>
              <input
                type="date"
                required
                value={contribDate}
                onChange={(e) => setContribDate(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Method">
              <select
                value={contribMethod}
                onChange={(e) => setContribMethod(e.target.value)}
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
            <input
              type="text"
              value={contribNotes}
              onChange={(e) => setContribNotes(e.target.value)}
              placeholder="e.g. Monthly reserve allocation"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setContribGoal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Add Contribution'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Savings Goal"
        message={`Permanently delete "${deleteTarget?.name}" and its contribution history?`}
        confirmLabel="Delete Goal"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
