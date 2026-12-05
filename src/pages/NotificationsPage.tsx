import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateDisplay } from '../lib/finance.ts';
import type { NotificationRecord, UserProfile } from '../types/finance.ts';
import { Button, EmptyState, FeedbackBanner, SectionHeader, Surface } from '../components/UI.tsx';

interface NotificationsPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onDataChanged: () => void;
}

const TYPE_LABELS: Record<string, { label: string; tone: string }> = {
  overdue_emi: { label: 'Overdue EMI', tone: 'text-[#C77C75]' },
  upcoming_emi: { label: 'Upcoming EMI', tone: 'text-[#D2A65F]' },
  subscription_renewal: { label: 'Subscription Renewal', tone: 'text-[#D8C69E]' },
  budget_warning: { label: 'Budget Alert', tone: 'text-[#C77C75]' },
  bill_due: { label: 'Bill Due', tone: 'text-[#D2A65F]' },
  goal_milestone: { label: 'Goal Milestone', tone: 'text-[#86A98B]' },
};

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  user,
  onUserUpdated,
  onDataChanged,
}) => {
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadNotifications = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications');
      setItems(res.notifications);
    } catch (err: any) {
      setError(err?.message || 'Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const unreadCount = items.filter((n) => !n.isRead).length;
  const visible = useMemo(
    () => (filter === 'unread' ? items.filter((n) => !n.isRead) : items),
    [items, filter]
  );

  const handleToggleRead = async (n: NotificationRecord) => {
    try {
      await apiRequest(`/api/notifications/${n.id}/read`, {
        method: 'POST',
        body: { isRead: !n.isRead },
      });
      await loadNotifications();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Could not update notification.');
    }
  };

  const handleReadAll = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setSuccess('All notifications marked as read.');
      await loadNotifications();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to mark notifications as read.');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}`, { method: 'DELETE' });
      await loadNotifications();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete notification.');
    }
  };

  const handlePrefToggle = async (
    key: 'notifyEmi' | 'notifySubscriptions' | 'notifyBudgets' | 'notifyBills' | 'notifyGoals',
    value: boolean
  ) => {
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: { [key]: value },
      });
      onUserUpdated(res.user);
      setSuccess('In-app notification preferences updated.');
    } catch (err: any) {
      setError(err?.message || 'Failed to update notification preferences.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Notifications"
        subtitle="In-app alerts for EMIs, subscription renewals, budget thresholds, bills, and savings milestones."
        actions={
          unreadCount > 0 ? (
            <Button variant="secondary" size="sm" onClick={handleReadAll}>
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All Read ({unreadCount})
            </Button>
          ) : null
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 space-y-4">
          <div className="inline-flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                filter === 'all' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A]'
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                filter === 'unread' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A]'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          <Surface className="overflow-hidden">
            {loading ? (
              <div className="p-6 text-sm text-[#A5A49A]">Loading notifications...</div>
            ) : visible.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title={filter === 'unread' ? 'All caught up' : 'No notifications yet'}
                  description="Alerts are generated automatically when EMIs, bills, renewals, budgets, or savings milestones require attention."
                />
              </div>
            ) : (
              <div className="divide-y divide-[#34352F]/70">
                {visible.map((n) => {
                  const meta = TYPE_LABELS[n.type] || { label: 'Alert', tone: 'text-[#D8C69E]' };
                  return (
                    <div
                      key={n.id}
                      className={`p-5 flex items-start justify-between gap-4 ${
                        n.isRead ? 'bg-[#20211E]' : 'bg-[#272823]/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-[#77776F]">
                          <span className={meta.tone}>{meta.label}</span>
                          <span className="mx-1.5">·</span>
                          <span className="font-mono tabular-nums">
                            {formatDateDisplay(n.createdAt.slice(0, 10), user.dateFormat)}
                          </span>
                          {!n.isRead && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span className="text-[#C6A66A] font-medium">Unread</span>
                            </>
                          )}
                        </p>
                        <p className="mt-1 text-sm font-medium text-[#F3F0E8]">{n.title}</p>
                        <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">{n.message}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleRead(n)}
                          title={n.isRead ? 'Mark as unread' : 'Mark as read'}
                          className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#181916] rounded cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(n.id)}
                          aria-label="Delete notification"
                          className="p-1.5 text-[#A5A49A] hover:text-[#C77C75] hover:bg-[#181916] rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Surface>
        </div>

        {/* In-App Notification Preferences */}
        <Surface className="xl:col-span-4 p-5 h-fit space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F0E8]">In-App Alert Preferences</h2>
            <p className="text-xs text-[#77776F] mt-1">
              Alerts appear exclusively inside the VALUEGUARDS Notification Centre. SMS, email, and push delivery are not enabled.
            </p>
          </div>
          <div className="divide-y divide-[#34352F]/70 text-sm">
            {(
              [
                ['notifyEmi', 'Upcoming & Overdue EMI Alerts'],
                ['notifySubscriptions', 'Subscription Renewal Alerts'],
                ['notifyBudgets', 'Budget Threshold Warnings'],
                ['notifyBills', 'Utility & Recurring Bill Due Alerts'],
                ['notifyGoals', 'Savings Goal Milestone Alerts'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="py-3.5 flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs text-[#F3F0E8]">{label}</span>
                <input
                  type="checkbox"
                  checked={user[key]}
                  onChange={(e) => handlePrefToggle(key, e.target.checked)}
                  className="accent-[#C6A66A] w-4 h-4 cursor-pointer"
                />
              </label>
            ))}
          </div>
        </Surface>
      </div>
    </div>
  );
};
