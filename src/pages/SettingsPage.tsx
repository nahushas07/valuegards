import React, { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { UserProfile } from '../types/finance.ts';
import {
  Button,
  ConfirmDialog,
  FeedbackBanner,
  Field,
  inputClass,
  SectionHeader,
  Surface,
} from '../components/UI.tsx';

interface SettingsPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onAccountDeleted: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  onUserUpdated,
  onAccountDeleted,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  const [currency, setCurrency] = useState(user.currency);
  const [dateFormat, setDateFormat] = useState(user.dateFormat);
  const [notifyEmi, setNotifyEmi] = useState(user.notifyEmi);
  const [notifySubscriptions, setNotifySubscriptions] = useState(user.notifySubscriptions);
  const [notifyBudgets, setNotifyBudgets] = useState(user.notifyBudgets);
  const [notifyBills, setNotifyBills] = useState(user.notifyBills);
  const [notifyGoals, setNotifyGoals] = useState(user.notifyGoals);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: {
          fullName,
          currency,
          dateFormat,
          notifyEmi,
          notifySubscriptions,
          notifyBudgets,
          notifyBills,
          notifyGoals,
        },
      });
      onUserUpdated(res.user);
      setSuccess('Profile and display preferences saved.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save profile preferences.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSavingPass(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/profile/change-password', {
        method: 'POST',
        body: { currentPassword: currentPassword || undefined, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(res.message);
    } catch (err: any) {
      setError(err?.message || 'Unable to change password.');
    } finally {
      setSavingPass(false);
    }
  };

  const handleExportArchive = async () => {
    setExporting(true);
    setError(null);
    try {
      const data = await apiRequest<any>('/api/profile/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VALUEGUARDS_personal_archive_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSuccess('Personal financial archive downloaded.');
    } catch (err: any) {
      setError(err?.message || 'Failed to export personal data.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setError(null);
    try {
      await apiRequest('/api/profile', { method: 'DELETE' });
      setDeleteOpen(false);
      onAccountDeleted();
    } catch (err: any) {
      setError(err?.message || 'Unable to delete account.');
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <SectionHeader
        title="Profile & Settings"
        subtitle="Manage account details, currency formatting, date display, security, and personal data export."
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Profile & Localization */}
      <Surface className="p-6">
        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#F3F0E8]">Account & Formatting Preferences</h2>
            <p className="text-xs text-[#77776F] mt-0.5">
              Indian Rupee (₹) uses Indian digit grouping (e.g. ₹1,25,000) across all tables and reports.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" required>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Email Address">
              <input type="email" value={user.email} disabled className={`${inputClass} opacity-60`} />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Display Currency">
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as any)}
                className={inputClass}
              >
                <option value="INR">Indian Rupee (₹) — Indian Numbering</option>
                <option value="USD">US Dollar ($)</option>
                <option value="EUR">Euro (€)</option>
                <option value="GBP">British Pound (£)</option>
              </select>
            </Field>
            <Field label="Date Format">
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as any)}
                className={inputClass}
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY (e.g. 05/12/2026)</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY (e.g. 12/05/2026)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (ISO 8601)</option>
              </select>
            </Field>
          </div>

          <div className="pt-3 border-t border-[#34352F]">
            <p className="text-xs font-medium text-[#A5A49A] mb-3">In-App Notification Categories</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#F3F0E8]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyEmi}
                  onChange={(e) => setNotifyEmi(e.target.checked)}
                  className="accent-[#C6A66A]"
                />
                Upcoming & Overdue EMI alerts
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifySubscriptions}
                  onChange={(e) => setNotifySubscriptions(e.target.checked)}
                  className="accent-[#C6A66A]"
                />
                Subscription renewal alerts
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyBudgets}
                  onChange={(e) => setNotifyBudgets(e.target.checked)}
                  className="accent-[#C6A66A]"
                />
                Budget threshold alerts
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyBills}
                  onChange={(e) => setNotifyBills(e.target.checked)}
                  className="accent-[#C6A66A]"
                />
                Bill due date alerts
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyGoals}
                  onChange={(e) => setNotifyGoals(e.target.checked)}
                  className="accent-[#C6A66A]"
                />
                Savings goal milestone alerts
              </label>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>
        </form>
      </Surface>

      {/* Password Security */}
      <Surface className="p-6">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#F3F0E8]">
              {user.hasPassword ? 'Change Password' : 'Set Account Password'}
            </h2>
            <p className="text-xs text-[#77776F] mt-0.5">
              Passwords are stored using salted scrypt hashing and never stored in plain text.
            </p>
          </div>

          {user.isDemo ? (
            <p className="text-xs text-[#D2A65F]">
              Password changes are disabled on the shared demonstration account.
            </p>
          ) : (
            <>
              {user.hasPassword && (
                <Field label="Current Password" required>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="New Password" required hint="Minimum 8 characters">
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Confirm New Password" required>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="secondary" disabled={savingPass}>
                  {savingPass ? 'Updating...' : 'Update Password'}
                </Button>
              </div>
            </>
          )}
        </form>
      </Surface>

      {/* Data Portability & Account Deletion */}
      <Surface className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-[#34352F]">
          <div>
            <h2 className="text-base font-semibold text-[#F3F0E8]">Export Personal Financial Data</h2>
            <p className="text-xs text-[#A5A49A] mt-0.5">
              Download a complete JSON archive of your income, expenses, budgets, subscriptions, loans, bills, and goals.
            </p>
          </div>
          <Button variant="secondary" onClick={handleExportArchive} disabled={exporting}>
            <Download className="w-4 h-4" />
            {exporting ? 'Preparing Archive...' : 'Export JSON Archive'}
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#C77C75]">Delete Account</h2>
            <p className="text-xs text-[#A5A49A] mt-0.5">
              Permanently remove your profile and cascade-delete all financial records stored under your account.
            </p>
          </div>
          <Button
            variant="danger"
            onClick={() => setDeleteOpen(true)}
            disabled={user.isDemo}
          >
            <Trash2 className="w-4 h-4" />
            Delete Account
          </Button>
        </div>
      </Surface>

      <ConfirmDialog
        open={deleteOpen}
        title="Permanently Delete Account"
        message="This action permanently deletes your VALUEGUARDS account and all income, expense, budget, loan, subscription, bill, and savings records. This cannot be undone."
        confirmLabel="Delete Permanently"
        loading={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDeleteAccount}
      />
    </div>
  );
};
