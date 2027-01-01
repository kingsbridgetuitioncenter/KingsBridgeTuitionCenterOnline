import React, {useCallback, useEffect, useState} from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {LEARNER_LEVELS} from '../lib/catalog';
import {
  batchCreateSchoolLearners,
  batchSaveSchoolResults,
  createSchoolLearner,
  deleteSchoolLearner,
  deleteSchoolRecord,
  deleteSchoolResult,
  fetchSchoolReportData,
  updateSchoolLearnerNotes,
  updateSchoolResult,
} from '../lib/firestoreService';
import type {ReportCardRankInfo} from '../lib/pdfExport';
import {useBackHandler} from '../lib/backStack';
import {AddSchoolModal} from './AddSchoolModal';
import {ClassReportCardsPanel} from './ClassReportCardsPanel';
import {ReportCardModal} from './ReportCardModal';
import {ThemeToggle} from './ThemeToggle';
import {PWAInstallButton} from './PWAInstallButton';
import {buildSchoolAppUrl} from '../lib/schoolMode';
import type {Assessment, SchoolBranding, SchoolRecord, Student} from '../types';

interface SchoolReportsViewProps {
  school: SchoolRecord;
  isAdmin: boolean;
  currentUserId: string;
  onSchoolUpdated: (school: SchoolRecord) => void;
  onSchoolDeleted?: (schoolId: string) => void;
  onBack?: () => void;
  onSignOut: () => void;
}

export function SchoolReportsView({
  school,
  isAdmin,
  currentUserId,
  onSchoolUpdated,
  onSchoolDeleted,
  onBack,
  onSignOut,
}: SchoolReportsViewProps) {
  const [learners, setLearners] = useState<Student[]>([]);
  const [results, setResults] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  // Add learner forms
  const [showAddLearner, setShowAddLearner] = useState(false);
  const [learnerName, setLearnerName] = useState('');
  const [learnerGrade, setLearnerGrade] = useState('Grade 12');
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [savingLearner, setSavingLearner] = useState(false);

  // Manage learners drawer
  const [showManageLearners, setShowManageLearners] = useState(false);
  const [confirmDeleteLearnerId, setConfirmDeleteLearnerId] = useState<string | null>(null);

  // School details edit modal
  const [showEditSchool, setShowEditSchool] = useState(false);
  const [focusSchoolPassword, setFocusSchoolPassword] = useState(false);
  const [confirmDeleteSchool, setConfirmDeleteSchool] = useState(false);

  // Report Card Preview modal
  const [reportStudent, setReportStudent] = useState<Student | null>(null);
  const [reportRankInfo, setReportRankInfo] = useState<ReportCardRankInfo | undefined>(undefined);
  const [reportGradesOverride, setReportGradesOverride] = useState<Assessment[] | undefined>(undefined);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopySchoolLink = async () => {
    const url = buildSchoolAppUrl(school.name);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      notify('School login link copied! Send this link so they open ONLY their Report Cards page.');
      window.setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      notify(`Share this link: ${url}`);
    }
  };

  useBackHandler(showAddLearner, () => setShowAddLearner(false));
  useBackHandler(showManageLearners, () => setShowManageLearners(false));

  const branding: SchoolBranding = {
    name: school.name,
    location: school.location,
    phone: school.phone,
    motto: school.motto,
    headTeacher: school.headTeacher,
  };

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? '' : prev));
    }, 5000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSchoolReportData(school.id);
      setLearners(data.learners);
      setResults(data.results);
    } catch (err) {
      console.error('Failed to load school report data:', err);
      notify('Could not load school learners and marks. Please check your connection.');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddSingleLearner = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = learnerName.trim();
    if (clean.length < 2) {
      notify('Please enter the learner name (at least 2 characters).');
      return;
    }
    setSavingLearner(true);
    try {
      await createSchoolLearner(school.id, {fullName: clean, gradeLevel: learnerGrade});
      setLearnerName('');
      await loadData();
      notify(`Added ${clean} (${learnerGrade}).`);
    } catch (err) {
      console.error('Could not add learner:', err);
      notify('Could not add learner. Please try again.');
    } finally {
      setSavingLearner(false);
    }
  };

  const handleAddBulkLearners = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = bulkText
      .split(/\r?\n|,/)
      .map((n) => n.trim())
      .filter((n) => n.length >= 2);
    if (names.length === 0) {
      notify('Paste at least one learner name (one per line).');
      return;
    }
    setSavingLearner(true);
    try {
      const count = await batchCreateSchoolLearners(school.id, names, learnerGrade);
      setBulkText('');
      setShowAddLearner(false);
      await loadData();
      notify(`Added ${count} ${count === 1 ? 'learner' : 'learners'} to ${learnerGrade}.`);
    } catch (err) {
      console.error('Could not add bulk learners:', err);
      notify('Could not add learners. Please try again.');
    } finally {
      setSavingLearner(false);
    }
  };

  const handleDeleteLearner = async (learner: Student) => {
    try {
      await deleteSchoolLearner(school.id, learner.id);
      setConfirmDeleteLearnerId(null);
      await loadData();
      notify(`Removed ${learner.fullName}.`);
    } catch (err) {
      console.error('Could not remove learner:', err);
      notify('Could not remove learner.');
    }
  };

  const handleDeleteSchool = async () => {
    try {
      await deleteSchoolRecord(school.id);
      onSchoolDeleted?.(school.id);
    } catch (err) {
      console.error('Could not delete school:', err);
      notify('Could not remove school.');
    }
  };

  return (
    <div className="min-h-screen bg-kb-canvas text-kb-ink flex flex-col">
      {/* Standalone School Report Cards Header */}
      <header className="bg-kb-surface border-b border-kb-border sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-kb-border rounded-md bg-kb-canvas text-kb-ink hover:bg-kb-subtle cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}
            <div className="w-9 h-9 rounded-md bg-kb-emerald-soft border border-kb-emerald-border flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-kb-emerald-text" />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-base sm:text-lg font-semibold text-kb-ink truncate">
                {school.name}
              </h1>
              <p className="text-[11px] text-kb-muted truncate">
                Report Cards Portal{school.location ? ` · ${school.location}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              aria-label="Refresh report data"
              className="p-2 text-kb-muted hover:text-kb-ink border border-kb-border rounded-md bg-kb-canvas cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <PWAInstallButton
              compact
              label="Install"
              shareUrlOverride={buildSchoolAppUrl(school.name)}
              modalTitle={`Install ${school.name} Report Cards`}
              modalSubtitle="Opens straight to your Report Cards portal on your phone or computer."
              appShortName={school.name}
              whatsappText={`Open and install ${school.name} Report Cards:\n${buildSchoolAppUrl(school.name)}\n\nTap the browser menu and choose "Install app" or "Add to Home Screen".`}
            />
            <ThemeToggle />
            <button
              type="button"
              onClick={() => {
                setFocusSchoolPassword(false);
                setShowEditSchool(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-kb-border rounded-md bg-kb-canvas text-kb-ink hover:bg-kb-subtle cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-kb-brass-text" />
              <span className="hidden sm:inline">School Details</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-kb-border rounded-md bg-kb-canvas text-kb-ink hover:bg-kb-subtle cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {notice && (
          <div className="bg-kb-emerald-soft border border-kb-emerald-border text-kb-emerald-text text-xs font-medium px-4 py-2.5 rounded-md flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick School Controls */}
        <section className="bg-kb-surface border border-kb-border rounded-lg p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-kb-ink">
              {learners.length} {learners.length === 1 ? 'Learner' : 'Learners'} · {results.length} Recorded Marks
            </p>
            <p className="text-xs text-kb-muted">
              Login Email: <span className="font-mono text-kb-ink">{school.adminEmail}</span> · Head Teacher: {school.headTeacher}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopySchoolLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-kb-border bg-kb-canvas text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-kb-emerald-text" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-kb-brass-text" />
              )}
              {copiedLink ? 'Link Copied' : 'Copy School Link'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusSchoolPassword(true);
                setShowEditSchool(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-kb-border bg-kb-canvas text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-kb-brass-text" />
              {!isAdmin
                ? 'Change Password'
                : school.linkedUid
                  ? 'Password / Reset'
                  : 'Set Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setShowAddLearner((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Learner
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(true);
                setShowAddLearner(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-kb-emerald-border bg-kb-emerald-soft text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft-hover cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Paste Class List
            </button>
            <button
              type="button"
              onClick={() => setShowManageLearners((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-kb-border bg-kb-canvas text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-kb-brass-text" />
              {showManageLearners ? 'Hide Roster' : 'Manage Learners'}
            </button>
          </div>
        </section>

        {/* Add Learner / Bulk Paste Drawer */}
        {showAddLearner && (
          <section className="bg-kb-surface border border-kb-border rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkMode(false)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    !bulkMode ? 'bg-[#0F4C3A] text-white' : 'bg-kb-canvas text-kb-ink border border-kb-border'
                  }`}
                >
                  Single Learner
                </button>
                <button
                  type="button"
                  onClick={() => setBulkMode(true)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    bulkMode ? 'bg-[#0F4C3A] text-white' : 'bg-kb-canvas text-kb-ink border border-kb-border'
                  }`}
                >
                  Paste Multiple Names
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowAddLearner(false)}
                className="p-1 text-kb-muted hover:text-kb-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!bulkMode ? (
              <form onSubmit={handleAddSingleLearner} className="grid sm:grid-cols-3 gap-3">
                <input
                  required
                  value={learnerName}
                  onChange={(e) => setLearnerName(e.target.value)}
                  placeholder="Full name (e.g. Chanda Mulenga)"
                  className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                />
                <select
                  value={learnerGrade}
                  onChange={(e) => setLearnerGrade(e.target.value)}
                  className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                >
                  {LEARNER_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={savingLearner}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingLearner ? 'Adding...' : 'Save Learner'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleAddBulkLearners} className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-medium text-kb-ink">Class / Grade for all pasted learners:</label>
                  <select
                    value={learnerGrade}
                    onChange={(e) => setLearnerGrade(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                  >
                    {LEARNER_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>{lvl}</option>
                    ))}
                  </select>
                </div>
                <textarea
                  required
                  rows={5}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'Paste one learner name per line:\nChanda Mulenga\nMwamba Phiri\nMutinta Hachonda'}
                  className="w-full px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddLearner(false)}
                    className="px-3 py-2 text-xs text-kb-muted cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingLearner}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingLearner ? 'Adding...' : 'Add All Learners'}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Manage Learners Roster */}
        {showManageLearners && (
          <section className="bg-kb-surface border border-kb-border rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-kb-ink">School Learners ({learners.length})</h3>
              {isAdmin && onSchoolDeleted && (
                confirmDeleteSchool ? (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-kb-danger-text font-medium">Remove this school?</span>
                    <button
                      type="button"
                      onClick={handleDeleteSchool}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#B42318] text-white rounded cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSchool(false)}
                      className="px-2 py-1 text-[11px] text-kb-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSchool(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-[#B42318]/30 rounded bg-kb-danger-soft-alt text-kb-danger-text cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove School
                  </button>
                )
              )}
            </div>
            {learners.length === 0 ? (
              <p className="text-xs text-kb-muted">No learners added yet. Use Add Learner or Paste Class List above.</p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {learners.map((lrn) => (
                  <div
                    key={lrn.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 border border-kb-border rounded-md bg-kb-canvas text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-kb-ink truncate">{lrn.fullName}</p>
                      <p className="text-[11px] text-kb-muted">{lrn.gradeLevel}</p>
                    </div>
                    {confirmDeleteLearnerId === lrn.id ? (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDeleteLearner(lrn)}
                          className="px-2 py-1 text-[11px] font-semibold bg-[#B42318] text-white rounded cursor-pointer"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLearnerId(null)}
                          className="px-1.5 py-1 text-[11px] text-kb-muted cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLearnerId(lrn.id)}
                        aria-label={`Remove ${lrn.fullName}`}
                        className="p-1 text-kb-muted hover:text-kb-danger-text cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Main Class Report Cards & Rankings Panel */}
        <ClassReportCardsPanel
          students={learners}
          assessments={results}
          attendance={[]}
          courses={[]}
          sessions={[]}
          isStaff
          isAdmin
          currentUserId={currentUserId}
          branding={branding}
          onSaveBatch={(entries) => batchSaveSchoolResults(school.id, entries)}
          onSaveNotes={(studentId, notes) => updateSchoolLearnerNotes(school.id, studentId, notes)}
          onUpdateResult={(resultId, input) => updateSchoolResult(school.id, resultId, input)}
          onDeleteResult={(resultId) => deleteSchoolResult(school.id, resultId)}
          onOpenReport={(student, rankInfo, filteredGrades) => {
            setReportRankInfo(rankInfo);
            setReportGradesOverride(filteredGrades);
            setReportStudent(student);
          }}
          onSaved={async (msg) => {
            await loadData();
            notify(msg);
          }}
          onError={(msg) => notify(msg)}
        />
      </main>

      {showEditSchool && (
        <AddSchoolModal
          existingSchool={school}
          isAdmin={isAdmin}
          focusPassword={focusSchoolPassword}
          onSaved={(updated) => {
            onSchoolUpdated(updated);
            setShowEditSchool(false);
            setFocusSchoolPassword(false);
            notify(`Updated details for ${updated.name}.`);
          }}
          onDelete={isAdmin && onSchoolDeleted ? handleDeleteSchool : undefined}
          onClose={() => {
            setShowEditSchool(false);
            setFocusSchoolPassword(false);
          }}
        />
      )}

      {reportStudent && (
        <ReportCardModal
          student={reportStudent}
          assessments={reportGradesOverride ?? results}
          attendance={[]}
          rankInfo={reportRankInfo}
          isStaff
          isAdmin
          currentUserId={currentUserId}
          branding={branding}
          onSaveNotes={(studentId, notes) => updateSchoolLearnerNotes(school.id, studentId, notes)}
          onUpdateResult={(resultId, input) => updateSchoolResult(school.id, resultId, input)}
          onDeleteResult={(resultId) => deleteSchoolResult(school.id, resultId)}
          onSaved={async (msg) => {
            await loadData();
            notify(msg);
          }}
          onError={(msg) => notify(msg)}
          onClose={() => {
            setReportStudent(null);
            setReportRankInfo(undefined);
            setReportGradesOverride(undefined);
          }}
        />
      )}
    </div>
  );
}
