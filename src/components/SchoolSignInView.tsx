import React, {useState} from 'react';
import {Building2, Eye, EyeOff, LogOut, Mail, Lock} from 'lucide-react';
import {ThemeToggle} from './ThemeToggle';
import {PWAInstallButton} from './PWAInstallButton';
import {buildSchoolAppUrl} from '../lib/schoolMode';
import type {SchoolRecord} from '../types';

interface SchoolSignInViewProps {
  schoolNameHint?: string;
  loading?: boolean;
  signedInEmail?: string;
  errorMessage?: string;
  availableSchools?: SchoolRecord[];
  onSelectSchool?: (school: SchoolRecord) => void;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onSignOut?: () => void;
}

export function SchoolSignInView({
  schoolNameHint,
  loading = false,
  signedInEmail,
  errorMessage,
  availableSchools = [],
  onSelectSchool,
  onGoogleSignIn,
  onEmailSignIn,
  onResetPassword,
  onSignOut,
}: SchoolSignInViewProps) {
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [info, setInfo] = useState('');

  const handleGoogle = async () => {
    setLocalError('');
    setInfo('');
    setBusy(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed')) {
        setLocalError('Could not complete Google sign-in. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setInfo('');
    if (!email.trim() || !password) {
      setLocalError('Please enter your school email and password.');
      return;
    }
    setBusy(true);
    try {
      await onEmailSignIn(email.trim(), password);
    } catch {
      setLocalError('Incorrect email or password. Please check and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setLocalError('');
    setInfo('');
    if (!email.trim()) {
      setLocalError('Enter your email address first, then click Forgot password.');
      return;
    }
    setBusy(true);
    try {
      await onResetPassword(email.trim());
      setInfo('Password reset link sent. Check your inbox.');
    } catch {
      setLocalError('Could not send reset email. Check the email address.');
    } finally {
      setBusy(false);
    }
  };

  const activeError = localError || errorMessage;

  return (
    <div className="min-h-screen bg-kb-canvas text-kb-ink flex flex-col">
      <header className="flex items-center justify-end gap-2 px-4 sm:px-6 h-14">
        <PWAInstallButton
          compact
          label="Install App"
          shareUrlOverride={typeof window !== 'undefined' ? buildSchoolAppUrl(schoolNameHint) : undefined}
          modalTitle={`Install ${schoolNameHint || 'School Report Cards'}`}
          modalSubtitle="Opens straight to your Report Cards portal on your phone or computer."
          appShortName={schoolNameHint || 'Report Cards'}
          whatsappText={`Open and install ${schoolNameHint || 'School Report Cards'}:\n${typeof window !== 'undefined' ? buildSchoolAppUrl(schoolNameHint) : ''}\n\nTap the browser menu and choose "Install app" or "Add to Home Screen".`}
        />
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center p-4 pb-16">
        <div className="w-full max-w-md bg-kb-surface border border-kb-border rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-kb-emerald-soft border border-kb-emerald-border flex items-center justify-center mx-auto">
              <Building2 className="w-6 h-6 text-kb-emerald-text" />
            </div>
            <h1 className="font-serif text-2xl font-semibold text-kb-ink">
              {schoolNameHint || 'School Report Cards'}
            </h1>
            <p className="text-xs text-kb-muted leading-relaxed">
              {loading
                ? 'Loading your school report cards portal...'
                : signedInEmail && availableSchools.length > 0
                  ? 'Select a school to open its report cards.'
                  : signedInEmail
                    ? 'This email is not yet registered for a school report cards portal.'
                    : 'Sign in with your registered school email to manage learners, enter marks, view rankings, and download PDF report cards.'}
            </p>
          </div>

          {loading ? (
            <div className="py-6 flex justify-center">
              <div className="w-7 h-7 border-2 border-kb-emerald-border border-t-transparent rounded-full animate-spin" />
            </div>
          ) : signedInEmail && availableSchools.length > 0 && onSelectSchool ? (
            <div className="space-y-2">
              {availableSchools.map((sch) => (
                <button
                  key={sch.id}
                  type="button"
                  onClick={() => onSelectSchool(sch)}
                  className="w-full flex items-center justify-between px-4 py-3 text-left border border-kb-border rounded-lg bg-kb-canvas hover:bg-kb-subtle cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-kb-ink truncate">{sch.name}</p>
                    {sch.location && <p className="text-[11px] text-kb-muted truncate">{sch.location}</p>}
                  </div>
                  <span className="text-xs font-semibold text-kb-emerald-text shrink-0 ml-2">Open</span>
                </button>
              ))}
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full mt-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out ({signedInEmail})
                </button>
              )}
            </div>
          ) : signedInEmail ? (
            <div className="space-y-4">
              <div className="p-3 text-xs rounded-md bg-kb-danger-soft-alt border border-[#B42318]/20 text-kb-danger-text text-center">
                Signed in as <strong>{signedInEmail}</strong>. Please ask your administrator to register this email for your school.
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Switch Account
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {activeError && (
                <div className="p-3 text-xs rounded-md bg-kb-danger-soft-alt border border-[#B42318]/20 text-kb-danger-text">
                  {activeError}
                </div>
              )}
              {info && (
                <div className="p-3 text-xs rounded-md bg-kb-emerald-soft border border-kb-emerald-border text-kb-emerald-text">
                  {info}
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Signing in...' : 'Continue with Google'}
              </button>

              {!showEmailForm ? (
                <button
                  type="button"
                  onClick={() => setShowEmailForm(true)}
                  className="w-full py-2 text-xs font-medium text-kb-muted hover:text-kb-ink cursor-pointer"
                >
                  Sign in with email &amp; password instead
                </button>
              ) : (
                <form onSubmit={handleEmailSubmit} className="space-y-3 pt-2 border-t border-kb-border">
                  <div className="relative">
                    <Mail className="w-4 h-4 text-kb-muted absolute left-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="School email"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                    />
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-kb-muted absolute left-3 top-2.5" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full pl-9 pr-9 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 text-kb-muted hover:text-kb-ink cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={handleReset}
                      className="text-kb-emerald-text hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
