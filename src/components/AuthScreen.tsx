import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { apiRequest, setFirebaseAuthMode, setSessionAuth } from '../lib/api.ts';
import type { UserProfile } from '../types/finance.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { Button, FeedbackBanner, Field, inputClass } from './UI.tsx';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

type AuthTab = 'login' | 'register' | 'forgot';

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currency, setCurrency] = useState<'INR' | 'USD' | 'EUR' | 'GBP'>('INR');
  const [resetCode, setResetCode] = useState('');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setFirebaseAuthMode();
      const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
      onAuthenticated(me.user);
    } catch (err: any) {
      setError(err?.message || 'Google sign-in could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemoAccess = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/demo', {
        method: 'POST',
        skipAuth: true,
      });
      setSessionAuth(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Unable to load demonstration workspace.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        skipAuth: true,
      });
      setSessionAuth(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: { fullName, email, password, currency },
        skipAuth: true,
      });
      setSessionAuth(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{
        message: string;
        verificationCode?: string;
        deliveryNote?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email },
        skipAuth: true,
      });
      setIssuedCode(res.verificationCode || null);
      if (res.verificationCode) setResetCode(res.verificationCode);
      setInfo(res.deliveryNote ? `${res.message} ${res.deliveryNote}` : res.message);
    } catch (err: any) {
      setError(err?.message || 'Could not initiate password recovery.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { email, resetCode, newPassword },
        skipAuth: true,
      });
      setInfo(res.message);
      setIssuedCode(null);
      setNewPassword('');
      setResetCode('');
      setTab('login');
    } catch (err: any) {
      setError(err?.message || 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111210] text-[#F3F0E8] grid lg:grid-cols-12">
      {/* Left architectural ledger panel */}
      <div className="hidden lg:flex lg:col-span-6 flex-col justify-between p-12 border-r border-[#34352F] bg-[#181916]">
        <div>
          <BrandLogo size="lg" />
        </div>

        <div className="max-w-lg space-y-8">
          <h1
            className="text-4xl xl:text-[44px] font-medium leading-[1.15] text-[#F3F0E8]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Structured oversight for income, expenses, budgets, loans, and long-term reserves.
          </h1>

          <div className="grid grid-cols-2 gap-x-8 gap-y-6 pt-6 border-t border-[#34352F]">
            <div>
              <p className="text-sm font-medium text-[#D8C69E]">Ledger & Cashflow</p>
              <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">
                Track every income stream, daily expense, custom category, and monthly budget limit in one private workspace.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-[#D8C69E]">Loans & Reducing-Balance EMI</p>
              <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">
                Full amortization schedules, recorded installment tracking, and prepayment impact simulations.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-[#D8C69E]">Subscriptions & Bills</p>
              <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">
                Unified payment calendar, renewal reminders, and usage-backed subscription leak review.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-[#D8C69E]">Reports & Financial Health</p>
              <p className="mt-1 text-xs text-[#A5A49A] leading-relaxed">
                Filtered PDF and CSV statements, what-if planning scenarios, and transparent health scoring.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-[#77776F]">
          Personal financial tracking workspace. Never enter banking passwords, card PINs, OTPs, or UPI PINs.
        </p>
      </div>

      {/* Right authentication panel */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden mb-6">
            <BrandLogo size="lg" />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                tab === 'login' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                tab === 'register' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('forgot');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                tab === 'forgot' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
              }`}
            >
              Reset Password
            </button>
          </div>

          {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
          {info && <FeedbackBanner type="info" message={info} onDismiss={() => setInfo(null)} />}

          <div className="bg-[#20211E] border border-[#34352F] rounded-md p-6 sm:p-7 space-y-5">
            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-[#F3F0E8]">Access your account</h2>
                  <p className="text-xs text-[#A5A49A] mt-1">Sign in with your email and password or Google account.</p>
                </div>

                <Field label="Email address" required>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputClass}
                    autoComplete="email"
                  />
                </Field>

                <Field label="Password" required>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className={inputClass}
                    autoComplete="current-password"
                  />
                </Field>

                <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                  {busy ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-[#F3F0E8]">Open a personal workspace</h2>
                  <p className="text-xs text-[#A5A49A] mt-1">All financial records are strictly isolated to your account.</p>
                </div>

                <Field label="Full name" required>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Rohan Kulkarni"
                    className={inputClass}
                    autoComplete="name"
                  />
                </Field>

                <Field label="Email address" required>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputClass}
                    autoComplete="email"
                  />
                </Field>

                <Field label="Password" required hint="Minimum 8 characters">
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a strong password"
                    className={inputClass}
                    autoComplete="new-password"
                  />
                </Field>

                <Field label="Primary currency">
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD' | 'EUR' | 'GBP')}
                    className={inputClass}
                  >
                    <option value="INR">Indian Rupee (₹)</option>
                    <option value="USD">US Dollar ($)</option>
                    <option value="EUR">Euro (€)</option>
                    <option value="GBP">British Pound (£)</option>
                  </select>
                </Field>

                <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                  {busy ? 'Creating account...' : 'Create Account'}
                </Button>
              </form>
            )}

            {tab === 'forgot' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-[#F3F0E8]">Password recovery</h2>
                  <p className="text-xs text-[#A5A49A] mt-1">
                    Request a time-limited verification code and set a new password.
                  </p>
                </div>

                <form onSubmit={handleRequestReset} className="space-y-3">
                  <Field label="Account email" required>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={inputClass}
                    />
                  </Field>
                  <Button type="submit" variant="secondary" className="w-full" disabled={busy}>
                    {busy ? 'Requesting code...' : 'Request Verification Code'}
                  </Button>
                </form>

                {issuedCode && (
                  <div className="p-3 rounded bg-[#181916] border border-[#C6A66A]/40 text-xs text-[#D8C69E] font-mono tabular-nums">
                    Verification Code: <span className="font-semibold text-[#F3F0E8]">{issuedCode}</span>
                  </div>
                )}

                <form onSubmit={handleCompleteReset} className="space-y-3 pt-4 border-t border-[#34352F]">
                  <Field label="Verification code" required>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="8-character code"
                      className={`${inputClass} font-mono`}
                    />
                  </Field>
                  <Field label="New password" required hint="Minimum 8 characters">
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className={inputClass}
                    />
                  </Field>
                  <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                    {busy ? 'Updating...' : 'Update Password'}
                  </Button>
                </form>
              </div>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[#34352F]" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-[#20211E] px-3 text-[#77776F]">Or continue with</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <Button variant="secondary" className="w-full" onClick={handleGoogleSignIn} disabled={busy}>
                Continue with Google
              </Button>
              <Button variant="ghost" className="w-full border border-[#34352F]" onClick={handleDemoAccess} disabled={busy}>
                Explore Demonstration Account (Sample Data)
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
