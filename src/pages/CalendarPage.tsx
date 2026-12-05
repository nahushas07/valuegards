import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  addDaysISO,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  sumMoney,
} from '../lib/finance.ts';
import type {
  BillRecord,
  LoanRecord,
  ReminderRecord,
  SubscriptionRecord,
  UserProfile,
} from '../types/finance.ts';
import {
  Button,
  EmptyState,
  FeedbackBanner,
  Field,
  inputClass,
  Modal,
  SectionHeader,
  Surface,
} from '../components/UI.tsx';

interface CalendarPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

interface CalendarEvent {
  id: string;
  title: string;
  sourceType: 'EMI' | 'Subscription' | 'Bill' | 'Custom';
  amount: number;
  dueDate: string;
  status: 'upcoming' | 'overdue' | 'paid';
}

export const CalendarPage: React.FC<CalendarPageProps> = ({ user, onDataChanged }) => {
  const today = getTodayISO();
  const [viewMode, setViewMode] = useState<'monthly' | 'weekly' | 'upcoming'>('monthly');
  const [cursorYear, setCursorYear] = useState(() => Number(today.slice(0, 4)));
  const [cursorMonth, setCursorMonth] = useState(() => Number(today.slice(5, 7))); // 1-12
  const [selectedDayISO, setSelectedDayISO] = useState<string>(today);

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [remOpen, setRemOpen] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remAmount, setRemAmount] = useState('');
  const [remDate, setRemDate] = useState(today);
  const [remNotes, setRemNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadCalendarData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [loansRes, subsRes, billsRes] = await Promise.all([
        apiRequest<{ loans: LoanRecord[] }>('/api/loans'),
        apiRequest<{ subscriptions: SubscriptionRecord[] }>('/api/subscriptions'),
        apiRequest<{ bills: BillRecord[]; reminders: ReminderRecord[] }>('/api/bills'),
      ]);

      const merged: CalendarEvent[] = [];

      for (const loan of loansRes.loans) {
        for (const inst of loan.installments) {
          merged.push({
            id: `emi-${inst.id}`,
            title: `${loan.loanName} · EMI #${inst.installmentNumber}`,
            sourceType: 'EMI',
            amount: inst.emiNum,
            dueDate: inst.dueDate,
            status: inst.status === 'paid' ? 'paid' : inst.dueDate < today ? 'overdue' : 'upcoming',
          });
        }
      }

      for (const sub of subsRes.subscriptions) {
        if (sub.status !== 'active') continue;
        merged.push({
          id: `sub-${sub.id}`,
          title: `${sub.name} Renewal`,
          sourceType: 'Subscription',
          amount: sub.amountNum,
          dueDate: sub.renewalDate,
          status: sub.renewalDate < today ? 'overdue' : 'upcoming',
        });
      }

      for (const b of billsRes.bills) {
        merged.push({
          id: `bill-${b.id}`,
          title: b.title,
          sourceType: 'Bill',
          amount: b.amountNum,
          dueDate: b.dueDate,
          status: b.status === 'paid' ? 'paid' : b.dueDate < today ? 'overdue' : 'upcoming',
        });
      }

      for (const r of billsRes.reminders) {
        if (r.sourceType !== 'custom') continue;
        merged.push({
          id: `rem-${r.id}`,
          title: r.title,
          sourceType: 'Custom',
          amount: r.amountNum,
          dueDate: r.dueDate,
          status: r.status === 'completed' ? 'paid' : r.dueDate < today ? 'overdue' : 'upcoming',
        });
      }

      merged.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      setEvents(merged);
    } catch (err: any) {
      setError(err?.message || 'Failed to load payment calendar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendarData();
  }, []);

  const monthKey = `${cursorYear}-${String(cursorMonth).padStart(2, '0')}`;
  const monthLabel = new Date(Date.UTC(cursorYear, cursorMonth - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(cursorYear, cursorMonth - 1 + delta, 1));
    setCursorYear(dt.getUTCFullYear());
    setCursorMonth(dt.getUTCMonth() + 1);
  };

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.dueDate) || [];
      list.push(ev);
      map.set(ev.dueDate, list);
    }
    return map;
  }, [events]);

  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(cursorYear, cursorMonth - 1, 1)).getUTCDay();
    const totalDays = new Date(Date.UTC(cursorYear, cursorMonth, 0)).getUTCDate();
    const cells: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ iso: null, dayNum: null });
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        iso: `${monthKey}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [cursorYear, cursorMonth, monthKey]);

  const monthEvents = useMemo(
    () => events.filter((e) => e.dueDate.startsWith(monthKey)),
    [events, monthKey]
  );

  const weekDates = useMemo(() => {
    const arr: string[] = [];
    for (let i = 0; i < 7; i++) arr.push(addDaysISO(today, i));
    return arr;
  }, [today]);

  const upcomingEvents = useMemo(
    () => events.filter((e) => e.status !== 'paid' && e.dueDate <= addDaysISO(today, 45)),
    [events, today]
  );

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/reminders', {
        method: 'POST',
        body: {
          title: remTitle,
          amount: Number(remAmount) || 0,
          dueDate: remDate,
          notes: remNotes,
        },
      });
      setRemOpen(false);
      setRemTitle('');
      setRemAmount('');
      setRemNotes('');
      setSuccess('Payment reminder added to calendar.');
      await loadCalendarData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to add reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedDayEvents = eventsByDate.get(selectedDayISO) || [];
  const monthScheduledTotal = sumMoney(monthEvents.filter((e) => e.status !== 'paid').map((e) => e.amount));

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Payment Calendar"
        subtitle="Unified schedule of EMI due dates, subscription renewals, utility bills, and custom reminders."
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setRemDate(selectedDayISO || today);
              setRemOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Reminder
          </Button>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded">
          {(
            [
              ['monthly', 'Monthly View'],
              ['weekly', 'Weekly View'],
              ['upcoming', 'Upcoming Payments'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setViewMode(k)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                viewMode === k ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {viewMode === 'monthly' && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#A5A49A] font-mono tabular-nums">
              Due in {monthLabel}: {formatCurrency(monthScheduledTotal, user.currency)}
            </span>
            <div className="inline-flex items-center border border-[#34352F] rounded bg-[#20211E]">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="p-2 text-[#A5A49A] hover:text-[#F3F0E8] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-xs font-medium text-[#F3F0E8] min-w-[130px] text-center">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="p-2 text-[#A5A49A] hover:text-[#F3F0E8] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <Surface className="p-6 text-sm text-[#A5A49A]">Building payment calendar...</Surface>
      ) : viewMode === 'monthly' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <Surface className="xl:col-span-8 p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#77776F] pb-2 border-b border-[#34352F]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 mt-2">
              {calendarDays.map((cell, idx) => {
                if (!cell.iso) {
                  return <div key={`empty-${idx}`} className="h-20 sm:h-24 bg-[#181916]/40 rounded" />;
                }
                const dayEvents = eventsByDate.get(cell.iso) || [];
                const isToday = cell.iso === today;
                const isSelected = cell.iso === selectedDayISO;
                const hasOverdue = dayEvents.some((e) => e.status === 'overdue');

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDayISO(cell.iso!)}
                    className={`h-20 sm:h-24 p-2 rounded border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#272823] border-[#C6A66A]'
                        : isToday
                          ? 'bg-[#20211E] border-[#C6A66A]/50'
                          : 'bg-[#181916]/80 border-[#34352F]/60 hover:border-[#34352F]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isToday ? 'text-[#C6A66A] font-semibold' : 'text-[#A5A49A]'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {dayEvents.length > 0 && (
                        <span
                          className={`text-[10px] font-mono tabular-nums ${
                            hasOverdue ? 'text-[#C77C75]' : 'text-[#D8C69E]'
                          }`}
                        >
                          {dayEvents.length}
                        </span>
                      )}
                    </div>
                    <div className="space-y-0.5 overflow-hidden">
                      {dayEvents.slice(0, 2).map((ev) => (
                        <p
                          key={ev.id}
                          className={`text-[10px] truncate ${
                            ev.status === 'paid'
                              ? 'text-[#86A98B] line-through'
                              : ev.status === 'overdue'
                                ? 'text-[#C77C75]'
                                : 'text-[#F3F0E8]'
                          }`}
                        >
                          {ev.title}
                        </p>
                      ))}
                      {dayEvents.length > 2 && (
                        <p className="text-[10px] text-[#77776F]">+{dayEvents.length - 2} more</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Surface>

          <Surface className="xl:col-span-4 p-5 space-y-4">
            <div className="pb-3 border-b border-[#34352F]">
              <h2 className="text-sm font-semibold text-[#F3F0E8]">
                Schedule for {formatDateDisplay(selectedDayISO, user.dateFormat)}
              </h2>
              <p className="text-xs text-[#77776F] mt-0.5">
                {selectedDayEvents.length} item{selectedDayEvents.length === 1 ? '' : 's'} due
              </p>
            </div>
            {selectedDayEvents.length === 0 ? (
              <p className="text-xs text-[#A5A49A] py-4">No payments due on this date.</p>
            ) : (
              <div className="divide-y divide-[#34352F]/70">
                {selectedDayEvents.map((ev) => (
                  <div key={ev.id} className="py-3 first:pt-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-[#F3F0E8]">{ev.title}</p>
                      <span className="text-sm font-mono tabular-nums text-[#D8C69E] shrink-0">
                        {formatCurrency(ev.amount, user.currency)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#77776F]">
                      {ev.sourceType} ·{' '}
                      <span
                        className={
                          ev.status === 'paid'
                            ? 'text-[#86A98B]'
                            : ev.status === 'overdue'
                              ? 'text-[#C77C75]'
                              : 'text-[#D2A65F]'
                        }
                      >
                        {ev.status === 'paid' ? 'Paid' : ev.status === 'overdue' ? 'Overdue' : 'Upcoming'}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        </div>
      ) : viewMode === 'weekly' ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDates.map((iso) => {
            const list = eventsByDate.get(iso) || [];
            const dayName = new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              timeZone: 'UTC',
            });
            return (
              <Surface key={iso} className={`p-3.5 min-h-[180px] ${iso === today ? 'border-[#C6A66A]' : ''}`}>
                <p className={`text-xs font-medium pb-2 border-b border-[#34352F] ${iso === today ? 'text-[#C6A66A]' : 'text-[#A5A49A]'}`}>
                  {dayName}
                </p>
                <div className="mt-3 space-y-2.5">
                  {list.length === 0 ? (
                    <p className="text-[11px] text-[#77776F]">Clear</p>
                  ) : (
                    list.map((ev) => (
                      <div key={ev.id} className="p-2 rounded bg-[#181916] border border-[#34352F]">
                        <p className="text-xs font-medium text-[#F3F0E8] leading-snug">{ev.title}</p>
                        <p className="mt-1 text-[11px] font-mono tabular-nums text-[#D8C69E]">
                          {formatCurrency(ev.amount, user.currency)}
                        </p>
                        <p className="text-[10px] text-[#77776F] mt-0.5">{ev.sourceType}</p>
                      </div>
                    ))
                  )}
                </div>
              </Surface>
            );
          })}
        </div>
      ) : upcomingEvents.length === 0 ? (
        <EmptyState
          title="No upcoming obligations in the next 45 days"
          description="Upcoming EMIs, renewals, bills, and custom reminders are consolidated here automatically."
          actionLabel="Add Reminder"
          onAction={() => setRemOpen(true)}
        />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#34352F] text-[11px] font-medium text-[#77776F]">
                  <th className="py-3.5 px-5">Due Date</th>
                  <th className="py-3.5 px-4">Payment Title</th>
                  <th className="py-3.5 px-4">Source</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#34352F]/70 text-sm">
                {upcomingEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-[#272823]/60">
                    <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#A5A49A]">
                      {formatDateDisplay(ev.dueDate, user.dateFormat)}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#F3F0E8]">{ev.title}</td>
                    <td className="py-3.5 px-4 text-xs text-[#A5A49A]">{ev.sourceType}</td>
                    <td className="py-3.5 px-4 text-xs">
                      <span className={ev.status === 'overdue' ? 'text-[#C77C75] font-medium' : 'text-[#D2A65F]'}>
                        {ev.status === 'overdue' ? 'Overdue' : 'Upcoming'}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono tabular-nums font-medium text-[#F3F0E8]">
                      {formatCurrency(ev.amount, user.currency, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal open={remOpen} title="Add Calendar Payment Reminder" onClose={() => setRemOpen(false)} maxWidthClass="max-w-md">
        <form onSubmit={handleAddReminder} className="space-y-4">
          <Field label="Title" required>
            <input
              type="text"
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="e.g. Health Insurance Annual Renewal"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={`Amount (${user.currency})`}>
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
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Notes">
            <input type="text" value={remNotes} onChange={(e) => setRemNotes(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setRemOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              Save Reminder
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
