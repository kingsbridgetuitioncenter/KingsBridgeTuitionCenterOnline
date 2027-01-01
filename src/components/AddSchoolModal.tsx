import React, {useState} from 'react';
import {Building2, Check, X} from 'lucide-react';
import {createSchool, updateSchoolDetails} from '../lib/firestoreService';
import {useBackHandler} from '../lib/backStack';
import type {SchoolRecord} from '../types';

interface AddSchoolModalProps {
  existingSchool?: SchoolRecord;
  isAdmin?: boolean;
  onSaved: (school: SchoolRecord, isNew: boolean) => void;
  onClose: () => void;
}

export function AddSchoolModal({
  existingSchool,
  isAdmin = true,
  onSaved,
  onClose,
}: AddSchoolModalProps) {
  useBackHandler(true, onClose);
  const [name, setName] = useState(existingSchool?.name || '');
  const [adminEmail, setAdminEmail] = useState(existingSchool?.adminEmail || '');
  const [location, setLocation] = useState(existingSchool?.location || '');
  const [phone, setPhone] = useState(existingSchool?.phone || '');
  const [motto, setMotto] = useState(existingSchool?.motto || '');
  const [headTeacher, setHeadTeacher] = useState(existingSchool?.headTeacher || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanName = name.trim();
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (cleanName.length < 2) {
      setError('Please enter the school name.');
      return;
    }
    if (!existingSchool && (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail))) {
      setError('Please enter a valid school login email (e.g. Google email).');
      return;
    }
    if (existingSchool && isAdmin && (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail))) {
      setError('Please enter a valid school login email.');
      return;
    }

    setSaving(true);
    try {
      if (existingSchool) {
        await updateSchoolDetails(existingSchool.id, {
          name: cleanName,
          location,
          phone,
          motto,
          headTeacher: headTeacher.trim() || 'Head Teacher',
          ...(isAdmin ? {adminEmail: cleanEmail} : {}),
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
          },
          false,
        );
      } else {
        const created = await createSchool({
          name: cleanName,
          location,
          phone,
          motto,
          headTeacher: headTeacher.trim() || 'Head Teacher',
          adminEmail: cleanEmail,
        });
        onSaved(created, true);
      }
    } catch (err) {
      console.error('Could not save school:', err);
      setError('Could not save school details. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-kb-surface border border-kb-border rounded-lg max-w-lg w-full p-6 space-y-5 shadow-xl my-8"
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
                : 'When this school signs in with the email below, they will see only their own Report Cards page.'}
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
                School Admin / Login Email *
              </label>
              <input
                required
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="e.g. schoolname@gmail.com"
                className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
              />
              <p className="text-[11px] text-kb-muted mt-1">
                Use their Google email so they sign in straight to their own Report Cards page.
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

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-kb-border">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : existingSchool ? 'Save Changes' : 'Create School'}
          </button>
        </div>
      </form>
    </div>
  );
}
