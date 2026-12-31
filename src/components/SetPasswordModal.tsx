import React, {useState} from 'react';
import {Eye, EyeOff, Lock, X} from 'lucide-react';
import {hasPasswordProvider, sendResetEmail, setOrUpdateAccountPassword} from '../lib/firebase';

interface SetPasswordModalProps {
  email: string;
  displayName: string;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

export function SetPasswordModal({email, displayName, onClose, onSaved}: SetPasswordModalProps) {
  const [alreadyLinked] = useState(() => hasPasswordProvider());
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Both password fields must match.');
      return;
    }
    setBusy(true);
    try {
      const result = await setOrUpdateAccountPassword(password);
      const msg =
        result === 'linked'
          ? `Password added for ${email}. You can now sign in with Email & Password OR Google on any device.`
          : `Password updated for ${email}.`;
      setInfo(msg);
      setPassword('');
      setConfirmPassword('');
      onSaved?.(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save password right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReset = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await sendResetEmail(email);
      setInfo(`Password reset link sent to ${email}. Check your inbox (and spam folder).`);
    } catch (err) {
      const code = (err as {code?: string})?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError('Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method first.');
      } else {
        setError('Could not send reset email right now. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-kb-surface border border-kb-border rounded-lg p-6 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-kb-emerald-soft text-kb-emerald-text flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-serif text-xl font-semibold text-kb-ink">
                {alreadyLinked ? 'Change Login Password' : 'Create Login Password'}
              </h2>
              <p className="text-xs text-kb-muted truncate max-w-[260px]">
                {displayName} · {email}
              </p>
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

        <p className="text-xs text-kb-muted leading-relaxed bg-kb-canvas border border-kb-border rounded-md px-3 py-2">
          {alreadyLinked
            ? 'Your account already has a password. You can update it below or keep using Continue with Google.'
            : 'Add a password to your Google account so you can also sign in with your email and password on any phone, laptop, or in-app browser. Your admin/staff role stays exactly the same.'}
        </p>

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

        <form onSubmit={handleSave} className="space-y-3.5" noValidate>
          <div className="space-y-1">
            <label htmlFor="kb-new-password" className="block text-xs font-medium text-kb-ink">
              New Password (min 8 characters)
            </label>
            <div className="relative">
              <input
                id="kb-new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter a strong password"
                className="w-full px-3 pr-10 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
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

          <div className="space-y-1">
            <label htmlFor="kb-confirm-password" className="block text-xs font-medium text-kb-ink">
              Confirm Password
            </label>
            <input
              id="kb-confirm-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
            />
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Saving...' : alreadyLinked ? 'Update Password' : 'Save My Password'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSendReset()}
              className="w-full py-2 text-xs font-medium border border-kb-border text-kb-ink bg-kb-canvas rounded-md hover:bg-kb-subtle disabled:opacity-60 cursor-pointer"
            >
              Send Reset Link to {email}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
