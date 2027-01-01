import React, {useState} from 'react';
import {Eye, EyeOff, Lock, Mail, X} from 'lucide-react';
import {ASSETS} from '../lib/catalog';
import {useBackHandler} from '../lib/backStack';

interface SignInModalProps {
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
}

export function SignInModal({
  onClose,
  onGoogleSignIn,
  onEmailSignIn,
  onResetPassword,
}: SignInModalProps) {
  useBackHandler(true, onClose);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setBusy(true);
    try {
      await onEmailSignIn(email, password);
      onClose();
    } catch (err) {
      const code = (err as {code?: string})?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setError('Incorrect email or password. If this is your Google/Gmail account (staff or admin), tap "Continue with Google" below instead.');
      } else if (code === 'auth/operation-not-allowed') {
        setError('Email & password login is not enabled yet in Firebase Authentication.');
      } else if (code === 'auth/too-many-requests') {
        setError('Too many attempts. Please wait a few minutes and try again.');
      } else if (code === 'auth/network-request-failed') {
        setError('Network error while signing in. Check your mobile data or Wi-Fi and try again.');
      } else {
        setError(`Could not sign in right now (${code || 'error'}). If opened from WhatsApp, tap ⋮ and choose "Open in Chrome".`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      const code = (err as {code?: string})?.code || '';
      const msg = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-blocked' || msg.includes('disallowed_useragent') || code === 'auth/operation-not-supported-in-this-environment') {
        setError('Google sign-in was blocked by this in-app browser. Tap ⋮ and choose "Open in Chrome" (or Safari), then sign in.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(`This domain (${window.location.hostname}) is not allowed for Google sign-in yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`);
      } else if (code === 'auth/network-request-failed') {
        setError('Network error contacting Google sign-in. Check your internet connection and try again.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Sign-in popup was closed before finishing. Tap "Continue with Google" and select your email.');
      } else {
        setError(`Google sign-in failed (${code || 'cancelled'}). Please try again in Chrome or Safari.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setError('');
    setInfo('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError('Enter your email address above first, then click Forgot password.');
      return;
    }
    setBusy(true);
    try {
      await onResetPassword(email);
      setInfo('If an account exists for that email, a password reset link has been sent.');
    } catch {
      setError('Could not send reset email right now. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-kb-surface border border-kb-border rounded-lg p-6 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img
              src={ASSETS.logoMark}
              alt="KingsBridge Tuition Center logo"
              className="w-9 h-9 object-contain shrink-0"
            />
            <div>
              <h2 className="font-serif text-xl font-semibold text-kb-ink">Sign In to Portal</h2>
              <p className="text-xs text-kb-muted">Learners, parents, tutors &amp; administration</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-kb-muted hover:text-kb-ink cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <p className="text-xs text-kb-danger-text bg-kb-danger-soft-alt border border-[#B42318]/20 rounded-md px-3 py-2 leading-relaxed">
            {error}
          </p>
        )}
        {info && (
          <p className="text-xs text-kb-emerald-text bg-kb-emerald-soft border border-kb-emerald-border/20 rounded-md px-3 py-2 leading-relaxed">
            {info}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="kb-login-email" className="block text-xs font-medium text-kb-ink">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-kb-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="kb-login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="learner@example.com"
                className="w-full pl-9 pr-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="kb-login-password" className="block text-xs font-medium text-kb-ink">
                Password
              </label>
              <button
                type="button"
                onClick={() => void handleReset()}
                className="text-[11px] font-medium text-kb-emerald-text hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-kb-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="kb-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full pl-9 pr-10 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-kb-muted hover:text-kb-ink cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {busy ? 'Signing in...' : 'Sign In with Email'}
          </button>
        </form>

        <div className="flex items-center gap-3 text-[11px] text-kb-muted">
          <span className="h-px flex-1 bg-kb-border" />
          <span>or</span>
          <span className="h-px flex-1 bg-kb-border" />
        </div>

        <button
          type="button"
          onClick={() => void handleGoogle()}
          disabled={busy}
          className="w-full py-2.5 text-sm font-medium border border-kb-border text-kb-ink bg-kb-canvas rounded-md hover:bg-kb-subtle disabled:opacity-60 transition-colors cursor-pointer"
        >
          Continue with Google
        </button>

        <p className="text-[11px] text-kb-muted text-center leading-relaxed">
          Staff &amp; tutors use Google Sign-In. Learners can sign in with the email and password provided by Mr. Moonze.
        </p>
        <p className="text-[10px] text-kb-muted text-center pt-1 border-t border-kb-border">
          Developed by Star Tech Solutions Ltd
        </p>
      </div>
    </div>
  );
}
