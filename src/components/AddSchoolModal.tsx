import React, {useEffect, useRef, useState} from 'react';
import {Building2, Check, Eye, EyeOff, KeyRound, Mail, Trash2, X} from 'lucide-react';
import {
  createSchoolAuthAccount,
  sendResetEmail,
  setOrUpdateAccountPassword,
} from '../lib/firebase';
import {createSchool, updateSchoolDetails} from '../lib/firestoreService';
import {useBackHandler} from '../lib/backStack';
import type {SchoolRecord} from '../types';

interface AddSchoolModalProps {
  existingSchool?: SchoolRecord;
  isAdmin?: boolean;
  focusPassword?: boolean;
  onSaved: (school: SchoolRecord, isNew: boolean) => void;
  onDelete?: () => Promise<void> | void;
  onClose: () => void;
}

function generateReadablePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

export function AddSchoolModal({
  existingSchool,
  isAdmin = true,
  focusPassword = false,
  onSaved,
  onDelete,
  onClose,
}: AddSchoolModalProps) {
  useBackHandler(true, onClose);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(existingSchool?.name || '');
  const [adminEmail, setAdminEmail] = useState(existingSchool?.adminEmail || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [location, setLocation] = useState(existingSchool?.location || '');
  const [phone, setPhone] = useState(existingSchool?.phone || '');
  const [motto, setMotto] = useState(existingSchool?.motto || '');
  const [headTeacher, setHeadTeacher] = useState(existingSchool?.headTeacher || '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (!focusPassword) return;
    const t = window.setTimeout(() => {
      passwordInputRef.current?.scrollIntoView({block: 'center', behavior: 'smooth'});
      passwordInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusPassword]);

  const canSetPasswordForSchool = isAdmin && (!existingSchool || !existingSchool.linkedUid);
  const isSchoolChangingOwnPassword = Boolean(existingSchool && !isAdmin);

  const handleSendReset = async () => {
    setError('');
    setInfo('');
    const target = adminEmail.trim().toLowerCase() || existingSchool?.adminEmail || '';
    if (!target || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) {
      setError('Enter a valid school login email first.');
      return;
    }
    setSendingReset(true);
    try {
      await sendResetEmail(target);
      setInfo(`Password reset link sent to ${target}.`);
    } catch {
      setError('Could not send password reset email. Check the email address and try again.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const cleanName = name.trim();
    const cleanEmail = adminEmail.trim().toLowerCase();
    const cleanPassword = loginPassword;

    if (cleanName.length < 2) {
      setError('Please enter the school name.');
      return;
    }
    if ((!existingSchool || isAdmin) && (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail))) {
      setError('Please enter a valid school login email.');
      return;
    }
    if ((canSetPasswordForSchool || isSchoolChangingOwnPassword) && cleanPassword.length > 0 && cleanPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSaving(true);
    try {
      if (existingSchool) {
        let nextLinkedUid = existingSchool.linkedUid;

        if (canSetPasswordForSchool && cleanPassword.length >= 8) {
          const account = await createSchoolAuthAccount({
            email: cleanEmail,
            password: cleanPassword,
            schoolName: cleanName,
          });
          nextLinkedUid = account.uid;
        } else if (isSchoolChangingOwnPassword && cleanPassword.length >= 8) {
          await setOrUpdateAccountPassword(cleanPassword);
        }

        await updateSchoolDetails(existingSchool.id, {
          name: cleanName,
          location,
          phone,
          motto,
          headTeacher: headTeacher.trim() || 'Head Teacher',
          ...(isAdmin ? {adminEmail: cleanEmail} : {}),
          ...(nextLinkedUid && nextLinkedUid !== existingSchool.linkedUid ? {linkedUid: nextLinkedUid} : {}),
        });
        onSaved(
          {
            ...existingSchool,
            name: cleanName,
            location: location.trim(),
            phone: phone.trim(),
            motto: motto.trim(),
            headTeacher: headTeacher.trim() || 'Head Teacher',
            adminEmail: isAdmin ? cleanEmail : existingSchool.adminEmail,
            linkedUid: nextLinkedUid,
          },
          false,
        );
      } else {
        let linkedUid: string | undefined;
        if (cleanPassword.length >= 8) {
          const account = await createSchoolAuthAccount({
            email: cleanEmail,
            password: cleanPassword,
            schoolName: cleanName,
          });
          linkedUid = account.uid;
        }
        const created = await createSchool({
          name: cleanName,
          location,
          phone,
          motto,
          headTeacher: headTeacher.trim() || 'Head Teacher',
          adminEmail: cleanEmail,
          linkedUid,
        });
        onSaved(created, true);
      }
    } catch (err) {
      console.error('Could not save school:', err);
      const message = err instanceof Error ? err.message : '';
      if (message && !message.startsWith('{')) {
        setError(message);
      } else {
        setError('Could not save school details. Please check your connection and try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-kb-surface border border-kb-border rounded-lg max-w-lg w-full p-6 space-y-5 shadow-xl my-4 sm:my-8"
      >
        <div className="flex items-start justify-between gap-3 border-b border-kb-border pb-3">
          <div className="space-y-0.5">
            <h2 className="font-serif text-lg font-semibold text-kb-ink flex items-center gap-2">
              <Building2 className="w-5 h-5 text-kb-emerald-text" />
              {existingSchool ? 'Edit School Details' : 'Add School (Report Cards Only)'}
            </h2>
            <p className="text-xs text-kb-muted">
              {existingSchool
                ? 'These details print on the school’s report cards and ranking PDFs.'
                : 'Set an email and password so this school signs in directly to only their Report Cards page.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close school modal"
            onClick={onClose}
            className="p-1.5 text-kb-muted hover:text-kb-ink cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-2.5 text-xs rounded-md bg-kb-danger-soft-alt text-kb-danger-text border border-[#B42318]/20">
            {error}
          </div>
        )}
        {info && (
          <div className="p-2.5 text-xs rounded-md bg-kb-emerald-soft text-kb-emerald-text border border-kb-emerald-border">
            {info}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-kb-ink mb-1">School Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monze Secondary School"
              className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
            />
          </div>

          {(!existingSchool || isAdmin) && (
            <div>
              <label className="block text-xs font-medium text-kb-ink mb-1">
                School Login Email *
              </label>
              <input
                required
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="e.g. schoolname@gmail.com"
                className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
              />
            </div>
          )}

          {canSetPasswordForSchool && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-kb-ink flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-kb-brass-text" />
                  {existingSchool ? 'Add Login Password (Optional)' : 'Login Password (8+ characters)'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setLoginPassword(generateReadablePassword());
                    setShowPassword(true);
                  }}
                  className="text-[11px] font-semibold text-kb-emerald-text hover:underline cursor-pointer"
                >
                  Generate
                </button>
              </div>
              <div className="relative">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Create password (leave blank for Google only)"
                  autoComplete="new-password"
                  className={`w-full pl-3 pr-10 py-2 text-sm border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border ${
                    focusPassword ? 'border-kb-emerald-border ring-2 ring-kb-emerald-border/25' : 'border-kb-border'
                  }`}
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
              <p className="text-[11px] text-kb-muted mt-1">
                Note this password down and share it with the school alongside their private link. For security, it is stored only in Firebase Auth and cannot be viewed again later.
              </p>
            </div>
          )}

          {isAdmin && existingSchool?.linkedUid && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-kb-canvas border border-kb-border">
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-kb-ink flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-kb-emerald-text" />
                  Password login is active
                </p>
                <p className="text-[11px] text-kb-muted">
                  Send a reset link if the school forgot their password.
                </p>
              </div>
              <button
                type="button"
                disabled={sendingReset}
                onClick={handleSendReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-kb-border rounded-md bg-kb-surface text-kb-ink hover:bg-kb-subtle disabled:opacity-60 cursor-pointer shrink-0"
              >
                <Mail className="w-3.5 h-3.5 text-kb-brass-text" />
                {sendingReset ? 'Sending...' : 'Send Reset Email'}
              </button>
            </div>
          )}

          {isSchoolChangingOwnPassword && (
            <div>
              <label className="block text-xs font-medium text-kb-ink mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-kb-brass-text" />
                Set / Change My Login Password (Optional)
              </label>
              <div className="relative">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter new password (8+ characters)"
                  autoComplete="new-password"
                  className={`w-full pl-3 pr-10 py-2 text-sm border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border ${
                    focusPassword ? 'border-kb-emerald-border ring-2 ring-kb-emerald-border/25' : 'border-kb-border'
                  }`}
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
              <p className="text-[11px] text-kb-muted mt-1">
                Leave blank to keep your current password.
              </p>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-kb-ink mb-1">Head Teacher / Director</label>
              <input
                value={headTeacher}
                onChange={(e) => setHeadTeacher(e.target.value)}
                placeholder="e.g. Mr. J. Banda"
                className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-kb-ink mb-1">Phone (Optional)</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +260 97..."
                className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-kb-ink mb-1">Location / Town</label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Monze, Southern Province, Zambia"
              className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-kb-ink mb-1">School Motto (Optional)</label>
            <input
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              placeholder="e.g. Excellence Through Discipline"
              className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-kb-border">
          <div>
            {existingSchool && isAdmin && onDelete && (
              confirmDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-kb-danger-text">Delete school &amp; marks?</span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={async () => {
                      setDeleting(true);
                      setError('');
                      try {
                        await onDelete();
                      } catch {
                        setError('Could not delete school. Please try again.');
                        setDeleting(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#B42318] text-white rounded-md disabled:opacity-60 cursor-pointer"
                  >
                    {deleting ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1.5 text-[11px] text-kb-muted cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#B42318]/30 rounded-md bg-kb-danger-soft-alt text-kb-danger-text cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete School
                </button>
              )
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || deleting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : existingSchool ? 'Save Changes' : 'Create School'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
