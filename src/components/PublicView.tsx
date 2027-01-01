import React, {useState} from 'react';
import {ArrowRight, CheckCircle2, LogOut, Menu, RefreshCw, Smartphone, X} from 'lucide-react';
import {ASSETS, CENTER_CONTACT, LEARNER_LEVELS, TUTOR_PROFILES, buildWhatsAppUrl, formatCurrency} from '../lib/catalog';
import {submitPublicInquiry} from '../lib/firestoreService';
import {LIVE_APP_URL, PWAInstallButton} from './PWAInstallButton';
import {ThemeToggle} from './ThemeToggle';
import type {ClassFormat, Course, PublicTutor, SubjectCategory} from '../types';

interface PublicViewProps {
  courses: Course[];
  publicTutors?: PublicTutor[];
  isSignedIn: boolean;
  onEnterPortal: () => void;
  onOpenDemoClassroom: () => void;
  onOpenQuizzes: () => void;
  onSignIn: () => void;
  onSignOut?: () => void;
}

const SUBJECT_FILTERS: Array<'All' | SubjectCategory> = ['All', 'Mathematics', 'Sciences', 'English', 'Exam Prep'];

export function PublicView({
  courses,
  publicTutors = [],
  isSignedIn,
  onEnterPortal,
  onOpenDemoClassroom,
  onOpenQuizzes,
  onSignIn,
  onSignOut,
}: PublicViewProps) {
  const [filter, setFilter] = useState<'All' | SubjectCategory>('All');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [parentName, setParentName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [studentName, setStudentName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('Grade 12');
  const [subjectInterest, setSubjectInterest] = useState('ECZ Mathematics (4024) — SC & GCE');
  const [preferredMode, setPreferredMode] = useState<ClassFormat>('Hybrid');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [lastWhatsAppUrl, setLastWhatsAppUrl] = useState('');

  const [savedToPortal, setSavedToPortal] = useState(false);

  const openWhatsAppDirect = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredCourses = filter === 'All' ? courses : courses.filter((c) => c.subject === filter);

  const handleBookCourse = (courseTitle: string, format: ClassFormat) => {
    setSubjectInterest(courseTitle);
    setPreferredMode(format);
    setSubmitted(false);
    setSubmitError('');
    document.getElementById('book-trial')?.scrollIntoView({behavior: 'smooth'});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    setSavedToPortal(false);
    const cleanParentName = parentName.trim();
    const cleanStudentName = studentName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanParentName.length < 2 || !cleanStudentName || !cleanEmail) {
      setSubmitError('Please fill in your full name (at least 2 characters), student name, and email address.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setSubmitError('Please enter a valid email address.');
      return;
    }

    const whatsappMessage = [
      `Hello ${CENTER_CONTACT.founderFullName}, I would like to submit a tuition request for KingsBridge Tuition Center (Monze):`,
      `- Parent / Guardian: ${cleanParentName}`,
      `- Student: ${cleanStudentName} (${gradeLevel})`,
      `- Program: ${subjectInterest}`,
      `- Preferred Mode: ${preferredMode}`,
      `- Tuition Rate: K100 / month`,
      phone.trim() ? `- Phone / WhatsApp: ${phone.trim()}` : '',
      `- Email: ${cleanEmail}`,
      message.trim() ? `- Notes: ${message.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const waUrl = buildWhatsAppUrl(whatsappMessage);
    setLastWhatsAppUrl(waUrl);

    setSubmitting(true);
    try {
      await submitPublicInquiry({
        parentName: cleanParentName,
        email: cleanEmail,
        phone,
        studentName: cleanStudentName,
        gradeLevel,
        subjectInterest,
        preferredMode,
        message,
      });
      setSavedToPortal(true);
      setSubmitted(true);
      setParentName('');
      setEmail('');
      setPhone('');
      setStudentName('');
      setMessage('');
      openWhatsAppDirect(waUrl);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      let friendly = 'Could not save your registration right now. Check your internet connection and try again, or send it directly on WhatsApp below.';
      if (raw.toLowerCase().includes('permission') || raw.toLowerCase().includes('insufficient')) {
        friendly = 'Registration could not be saved due to database permissions. Please send your request on WhatsApp below so our team can register you.';
      }
      setSubmitError(friendly);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-kb-canvas text-kb-ink">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-kb-canvas/95 backdrop-blur border-b border-kb-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2 font-serif text-lg sm:text-xl font-semibold tracking-tight text-kb-ink whitespace-nowrap shrink-0"
          >
            <img
              src={ASSETS.logoMark}
              alt="KingsBridge Tuition Center logo"
              className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0"
            />
            <span>KingsBridge</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-kb-muted">
            <a href="#programs" className="hover:text-kb-ink transition-colors whitespace-nowrap shrink-0">
              Programs
            </a>
            <a href="#online-classes" className="hover:text-kb-ink transition-colors whitespace-nowrap shrink-0">
              Online Classes
            </a>
            <button
              type="button"
              onClick={onOpenQuizzes}
              className="hover:text-kb-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              ECZ Quizzes
            </button>
            <a href="#tutors" className="hover:text-kb-ink transition-colors whitespace-nowrap shrink-0">
              Tutors
            </a>
            <a href="#book-trial" className="hover:text-kb-ink transition-colors whitespace-nowrap shrink-0">
              Book Trial
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  try {
                    if ('serviceWorker' in navigator) {
                      const reg = await navigator.serviceWorker.getRegistration();
                      await reg?.update();
                    }
                  } catch {
                    // Reload anyway
                  }
                  window.location.reload();
                })();
              }}
              title="Refresh app"
              aria-label="Refresh app"
              className="inline-flex items-center justify-center p-2 text-kb-muted border border-kb-border bg-kb-surface rounded-md hover:bg-kb-subtle hover:text-kb-ink cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <ThemeToggle />
            <div className="hidden sm:block">
              <PWAInstallButton compact alwaysShow label="Get App" />
            </div>
            <button
              type="button"
              onClick={isSignedIn ? onEnterPortal : onSignIn}
              className="hidden sm:inline-flex px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSignedIn ? 'Open Portal' : 'Sign In / Portal'}
            </button>
            {isSignedIn && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Log out"
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#B42318] sm:text-kb-danger-text sm:bg-kb-danger-soft border border-[#B42318]/30 rounded-md hover:bg-[#912018] sm:hover:bg-kb-danger-soft-alt transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>Log Out</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer shrink-0"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-kb-border bg-kb-surface px-6 py-4 space-y-3">
            <a href="#programs" onClick={() => setMobileMenuOpen(false)} className="block text-sm font-medium py-1">
              Programs
            </a>
            <a href="#online-classes" onClick={() => setMobileMenuOpen(false)} className="block text-sm font-medium py-1">
              Online Classes
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenQuizzes();
              }}
              className="block w-full text-left text-sm font-medium py-1 cursor-pointer"
            >
              ECZ Quizzes
            </button>
            <a href="#tutors" onClick={() => setMobileMenuOpen(false)} className="block text-sm font-medium py-1">
              Tutors
            </a>
            <a href="#book-trial" onClick={() => setMobileMenuOpen(false)} className="block text-sm font-medium py-1">
              Book Trial
            </a>
            <div className="pt-1">
              <PWAInstallButton alwaysShow fullWidth label="Install Mobile App" />
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                if (isSignedIn) onEnterPortal();
                else onSignIn();
              }}
              className="w-full mt-2 px-4 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer"
            >
              {isSignedIn ? 'Open Portal' : 'Sign In / Portal'}
            </button>
            {isSignedIn && onSignOut && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignOut();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-kb-danger-text border border-[#B42318]/25 bg-kb-danger-soft rounded-md cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Log Out
              </button>
            )}
            <div className="pt-1 flex justify-center">
              <PWAInstallButton compact />
            </div>
          </div>
        )}
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-10 lg:pt-16 lg:pb-14">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-7">
              <p className="text-xs font-medium tracking-wide text-kb-emerald-text">
                Monze, Zambia · Founded by {CENTER_CONTACT.founderFullName} · In-Center &amp; Live Online
              </p>
              <h1 className="font-serif text-[clamp(2.35rem,4.2vw,3.85rem)] font-semibold leading-[1.08] tracking-tight text-kb-ink">
                Structured ECZ tuition that builds calm, lasting exam confidence.
              </h1>
              <p className="text-base lg:text-lg text-kb-muted leading-relaxed max-w-xl">
                Focused tuition in Monze, Southern Province for Grades 10–12, Forms 1–6, and GCE external candidates—covering Mathematics, Pure Sciences, and English with an integrated live online classroom, shared whiteboard, and parent progress portal.
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-1">
                <a
                  href="#book-trial"
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0"
                >
                  Book a Free Trial
                  <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={onOpenDemoClassroom}
                  className="text-sm font-semibold text-kb-ink underline underline-offset-4 decoration-[#9C7125] hover:text-kb-emerald-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Preview Live Classroom
                </button>
                <button
                  type="button"
                  onClick={onOpenQuizzes}
                  className="text-sm font-medium text-kb-muted hover:text-kb-emerald-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Try ECZ Quiz
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[380px] rounded-lg overflow-hidden bg-kb-emerald-soft border border-kb-border">
                <img
                  src={ASSETS.heroCampus}
                  alt="Black Zambian tutor guiding four Black Zambian secondary students studying Mathematics and Science at KingsBridge Tuition Center in Monze"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 3-Column Proof Strip */}
          <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 border-y border-kb-border divide-y sm:divide-y-0 sm:divide-x divide-[#E2E5DE]">
            <div className="py-6 sm:pr-8">
              <p className="font-mono text-3xl font-semibold text-kb-ink tabular-nums">ECZ</p>
              <p className="mt-1 text-sm text-kb-muted">Grades 10–12, Forms 1–6, School Certificate &amp; GCE</p>
            </div>
            <div className="py-6 sm:px-8">
              <p className="font-mono text-3xl font-semibold text-kb-ink tabular-nums">Hybrid</p>
              <p className="mt-1 text-sm text-kb-muted">Attend in Monze or join live online from anywhere in Zambia</p>
            </div>
            <div className="py-6 sm:pl-8">
              <p className="font-mono text-3xl font-semibold text-kb-ink tabular-nums">K100</p>
              <p className="mt-1 text-sm text-kb-muted">Per subject, per month across all ECZ &amp; online classes</p>
            </div>
          </div>
        </section>

        {/* Programs Section */}
        <section id="programs" className="max-w-7xl mx-auto px-6 py-16 lg:py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="space-y-2 max-w-xl">
              <p className="text-xs font-medium text-kb-emerald-text">ECZ Syllabus Programs</p>
              <h2 className="font-serif text-3xl lg:text-4xl font-semibold tracking-tight text-kb-ink">
                Structured classes by subject and grade level
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-kb-subtle rounded-md overflow-x-auto">
              {SUBJECT_FILTERS.map((subj) => (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setFilter(subj)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === subj
                      ? 'bg-kb-surface text-kb-ink shadow-xs'
                      : 'text-kb-muted hover:text-kb-ink'
                  }`}
                >
                  {subj}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => (
              <article
                key={course.id}
                className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-kb-muted">
                    <span>{course.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{course.level}</span>
                    <span aria-hidden="true">·</span>
                    <span>{course.format}</span>
                  </div>
                  <h3 className="font-serif text-xl font-semibold text-kb-ink leading-snug">
                    {course.title}
                  </h3>
                  <p className="text-sm text-kb-muted leading-relaxed">{course.description}</p>
                </div>

                <div className="pt-4 border-t border-kb-border space-y-4">
                  <div className="flex items-center justify-between text-xs text-kb-muted">
                    <span>{course.schedule}</span>
                    <span className="tabular-nums">{course.capacity - course.enrolledCount} spaces left</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="font-mono text-lg font-semibold text-kb-ink tabular-nums">
                      {formatCurrency(course.monthlyFee)}
                      <span className="font-sans text-xs font-normal text-kb-muted"> / subject / mo</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <a
                        href={buildWhatsAppUrl(`Hello ${CENTER_CONTACT.founderFullName}, I would like to inquire about ${course.title} at KingsBridge Tuition Center in Monze.`)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-kb-muted hover:text-kb-emerald-text whitespace-nowrap shrink-0"
                      >
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => handleBookCourse(course.title, course.format)}
                        className="text-xs font-semibold text-kb-emerald-text hover:text-kb-ink underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Book Trial
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Official Tuition Notice Poster */}
          <div className="mt-12 bg-kb-surface border border-kb-border rounded-lg p-6 sm:p-8 grid md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-5 lg:col-span-4">
              <div className="rounded-lg overflow-hidden border border-kb-border bg-kb-canvas max-w-xs mx-auto md:mx-0">
                <img
                  src={ASSETS.tuitionPoster}
                  alt="KingsBridge Tuition Center Monze flyer: K100 per subject per month for Biology, Chemistry, Physics, and Mathematics"
                  className="w-full h-auto object-contain"
                />
              </div>
            </div>
            <div className="md:col-span-7 lg:col-span-8 space-y-4">
              <p className="text-xs font-medium text-kb-emerald-text">Core Science &amp; Mathematics Intake · Monze</p>
              <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-kb-ink">
                K100 per subject, per month
              </h3>
              <p className="text-sm sm:text-base text-kb-muted leading-relaxed max-w-2xl">
                Small-group lessons in Biology (Cell Biology, Genetics, Ecology), Chemistry (Organic, Inorganic, Reactions &amp; Lab Concepts), Physics (Mechanics, Electricity, Waves &amp; Energy), and Mathematics (Algebra, Calculus, Trigonometry &amp; Statistics).
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-kb-muted">
                <a
                  href="#book-trial"
                  className="inline-flex items-center gap-2 px-5 py-2.5 font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors"
                >
                  Enroll Now
                  <ArrowRight className="w-4 h-4" />
                </a>
                <span className="font-mono">
                  {CENTER_CONTACT.phoneDisplay} · {CENTER_CONTACT.posterHours}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Live Online Classroom Feature */}
        <section id="online-classes" className="bg-kb-surface border-y border-kb-border">
          <div className="max-w-7xl mx-auto px-6 py-16 lg:py-24 grid lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6">
              <div className="h-72 sm:h-96 lg:h-full min-h-[360px] rounded-lg overflow-hidden bg-kb-subtle border border-kb-border">
                <img
                  src={ASSETS.classroomDesk}
                  alt="Online tutoring desk with geometric math diagrams on laptop screen and handwritten notes"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col justify-center space-y-8">
              <div className="space-y-3">
                <p className="text-xs font-medium text-kb-emerald-text">Integrated Live Online Classroom</p>
                <h2 className="font-serif text-3xl lg:text-4xl font-semibold tracking-tight text-kb-ink">
                  Every lesson works seamlessly online and in-center
                </h2>
                <p className="text-base text-kb-muted leading-relaxed">
                  Students who cannot travel—or prefer learning from home—join the exact same curriculum inside our built-in Live Classroom with zero extra software installs.
                </p>
              </div>

              <div className="divide-y divide-[#E2E5DE] border-y border-kb-border">
                <div className="py-4 flex gap-4">
                  <span className="font-mono text-xs text-kb-brass-text pt-0.5 tabular-nums">01.</span>
                  <div>
                    <h3 className="text-sm font-semibold text-kb-ink">One-Click Live Video Room</h3>
                    <p className="text-sm text-kb-muted mt-0.5">Launch a built-in live video room immediately or connect your center&apos;s Zoom and Google Meet links.</p>
                  </div>
                </div>
                <div className="py-4 flex gap-4">
                  <span className="font-mono text-xs text-kb-brass-text pt-0.5 tabular-nums">02.</span>
                  <div>
                    <h3 className="text-sm font-semibold text-kb-ink">Real-Time Collaborative Whiteboard</h3>
                    <p className="text-sm text-kb-muted mt-0.5">Work through equations together live across whiteboard, chalkboard, and graph-grid surfaces with PNG export.</p>
                  </div>
                </div>
                <div className="py-4 flex gap-4">
                  <span className="font-mono text-xs text-kb-brass-text pt-0.5 tabular-nums">03.</span>
                  <div>
                    <h3 className="text-sm font-semibold text-kb-ink">Class Chat, Hand Raise &amp; Handouts</h3>
                    <p className="text-sm text-kb-muted mt-0.5">Live Q&amp;A synced in real time alongside worksheets, lesson notes, and session recordings.</p>
                  </div>
                </div>
                <div className="py-4 flex gap-4">
                  <span className="font-mono text-xs text-kb-brass-text pt-0.5 tabular-nums">04.</span>
                  <div>
                    <h3 className="text-sm font-semibold text-kb-ink">Automatic Attendance Logging</h3>
                    <p className="text-sm text-kb-muted mt-0.5">Joining an online session records attendance directly in the parent and admin portal.</p>
                  </div>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={onOpenDemoClassroom}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                >
                  Open Live Classroom
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Tutors Section */}
        <section id="tutors" className="max-w-7xl mx-auto px-6 py-16 lg:py-20">
          {(() => {
            const combinedTutors = [
              ...TUTOR_PROFILES,
              ...publicTutors
                .filter(
                  (pt) =>
                    pt.isPublic &&
                    !TUTOR_PROFILES.some(
                      (base) => base.name.toLowerCase() === pt.fullName.toLowerCase(),
                    ),
                )
                .map((pt) => ({
                  name: pt.fullName,
                  role: pt.roleTitle,
                  credentials: pt.credentials,
                  bio: pt.bio,
                  photo: pt.photoUrl,
                  subjects: pt.subjects,
                })),
            ];
            return (
              <>
                <div className="space-y-2 mb-10 max-w-xl">
                  <p className="text-xs font-medium text-kb-emerald-text">Founder &amp; Faculty · Monze, Zambia</p>
                  <h2 className="font-serif text-3xl lg:text-4xl font-semibold tracking-tight text-kb-ink">
                    {combinedTutors.length === 1
                      ? 'Meet the Founder & Leader Tutor'
                      : `Led by Founder ${CENTER_CONTACT.founderFullName}`}
                  </h2>
                </div>

                {combinedTutors.length === 1 ? (
                  <div className="grid md:grid-cols-12 gap-8 lg:gap-12 items-center bg-kb-surface border border-kb-border rounded-lg p-6 sm:p-8 lg:p-10">
                    <div className="md:col-span-5 lg:col-span-4">
                      <div className="aspect-[3/4] rounded-lg overflow-hidden bg-kb-subtle border border-kb-border max-w-sm mx-auto md:mx-0">
                        <img
                          src={combinedTutors[0].photo}
                          alt={`${combinedTutors[0].name}, ${combinedTutors[0].role}`}
                          className="w-full h-full object-cover object-top"
                        />
                      </div>
                    </div>
                    <div className="md:col-span-7 lg:col-span-8 space-y-4">
                      <p className="text-xs font-medium text-kb-emerald-text">
                        {combinedTutors[0].role} · {combinedTutors[0].credentials}
                      </p>
                      <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-kb-ink">
                        {combinedTutors[0].name}
                      </h3>
                      <p className="text-sm sm:text-base text-kb-muted leading-relaxed max-w-2xl">
                        {combinedTutors[0].bio}
                      </p>
                      <p className="text-xs sm:text-sm font-medium text-kb-ink pt-1">
                        {combinedTutors[0].subjects}
                      </p>
                      <div className="pt-3 flex flex-wrap items-center gap-4 border-t border-kb-border">
                        <a
                          href={buildWhatsAppUrl(`Hello ${CENTER_CONTACT.founderFullName}, I would like to inquire about classes at KingsBridge Tuition Center in Monze.`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors"
                        >
                          Message {CENTER_CONTACT.founderFullName} on WhatsApp
                        </a>
                        <span className="font-mono text-xs text-kb-muted">{CENTER_CONTACT.phoneDisplay}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
                    {combinedTutors.map((tutor) => {
                      const initials = tutor.name
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase() || '')
                        .join('');
                      return (
                        <div key={tutor.name} className="space-y-4">
                          <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#0F4C3A] border border-kb-border flex items-center justify-center">
                            {tutor.photo ? (
                              <img
                                src={tutor.photo}
                                alt={`${tutor.name}, ${tutor.role}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover object-top"
                              />
                            ) : (
                              <span className="font-serif text-5xl font-semibold text-[#F9F9F7] tracking-tight">
                                {initials || 'KB'}
                              </span>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <p className="text-xs text-kb-muted">
                              {tutor.role}
                              {tutor.credentials ? ` · ${tutor.credentials}` : ''}
                            </p>
                            <h3 className="font-serif text-xl font-semibold text-kb-ink">{tutor.name}</h3>
                            {tutor.bio && (
                              <p className="text-sm text-kb-muted leading-relaxed">{tutor.bio}</p>
                            )}
                            <p className="text-xs font-medium text-kb-emerald-text pt-1">{tutor.subjects}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </section>

        {/* Booking Form */}
        <section id="book-trial" className="bg-kb-subtle border-t border-kb-border">
          <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20 grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5 space-y-5">
              <p className="text-xs font-medium text-kb-emerald-text">Admissions &amp; Free Assessment</p>
              <h2 className="font-serif text-3xl lg:text-4xl font-semibold tracking-tight text-kb-ink">
                Book a diagnostic trial lesson
              </h2>
              <p className="text-sm lg:text-base text-kb-muted leading-relaxed">
                Every new learner starts with a diagnostic lesson in Monze or live online so we place them in the right ECZ group and share a clear study plan with parents.
              </p>
              <div className="pt-4 space-y-2 text-sm text-kb-muted border-t border-kb-border">
                <p><span className="font-medium text-kb-ink">Location:</span> {CENTER_CONTACT.location}</p>
                <p><span className="font-medium text-kb-ink">Founder:</span> {CENTER_CONTACT.founderFullName}</p>
                <p><span className="font-medium text-kb-ink">Hours (CAT):</span> {CENTER_CONTACT.posterHours}</p>
                <p><span className="font-medium text-kb-ink">Admissions:</span> {CENTER_CONTACT.email}</p>
                <p><span className="font-medium text-kb-ink">Call / WhatsApp:</span> {CENTER_CONTACT.phoneDisplay}</p>
                <div className="pt-2">
                  <a
                    href={buildWhatsAppUrl('Hello KingsBridge Tuition Center Monze, I would like to inquire about enrolling a learner.')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft transition-colors"
                  >
                    Chat on WhatsApp
                  </a>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="bg-kb-surface border border-kb-border rounded-lg p-6 sm:p-8">
                {submitted ? (
                  <div className="py-10 text-center space-y-4">
                    <CheckCircle2 className="w-10 h-10 text-kb-emerald-text mx-auto" />
                    <h3 className="font-serif text-2xl font-semibold text-kb-ink">
                      {savedToPortal ? 'Registration saved & ready on WhatsApp' : 'Request ready on WhatsApp'}
                    </h3>
                    <p className="text-sm text-kb-muted max-w-md mx-auto">
                      {savedToPortal
                        ? `Your registration details have been saved in KingsBridge and opened in WhatsApp for ${CENTER_CONTACT.founderFullName} (${CENTER_CONTACT.phoneDisplay}).`
                        : `Your request is ready for WhatsApp (${CENTER_CONTACT.phoneDisplay}).`}
                      {' '}If WhatsApp did not open automatically, tap the button below.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-4 pt-1">
                      {lastWhatsAppUrl && (
                        <a
                          href={lastWhatsAppUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors"
                        >
                          Send on WhatsApp
                          <ArrowRight className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setSubmitted(false)}
                        className="text-sm font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                      >
                        Submit another inquiry
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-5">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Parent / Guardian Name *</span>
                        <input
                          type="text"
                          required
                          value={parentName}
                          onChange={(e) => setParentName(e.target.value)}
                          placeholder="e.g. Sarah Mitchell"
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Email Address *</span>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="sarah@example.com"
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        />
                      </label>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Student Name *</span>
                        <input
                          type="text"
                          required
                          value={studentName}
                          onChange={(e) => setStudentName(e.target.value)}
                          placeholder="e.g. Chibesa"
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Grade / Level</span>
                        <select
                          value={gradeLevel}
                          onChange={(e) => setGradeLevel(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        >
                          {LEARNER_LEVELS.map((y) => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Phone / WhatsApp</span>
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+260 97 700 0000"
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        />
                      </label>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Program of Interest</span>
                        <select
                          value={subjectInterest}
                          onChange={(e) => setSubjectInterest(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        >
                          {courses.map((c) => (
                            <option key={c.id} value={c.title}>{c.title}</option>
                          ))}
                          <option value="General Academic Consultation">General Academic Consultation</option>
                        </select>
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-kb-ink">Preferred Mode</span>
                        <select
                          value={preferredMode}
                          onChange={(e) => setPreferredMode(e.target.value as ClassFormat)}
                          className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                        >
                          <option value="Hybrid">Hybrid (In-Center &amp; Online)</option>
                          <option value="Online Live">Online Live Classroom</option>
                          <option value="In-Center">In-Center Tuition</option>
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-kb-ink">Exam Goals or Target Subjects</span>
                      <textarea
                        rows={3}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Share whether the learner is in Grade 10–12, Form 1–6, or GCE and which topics need support."
                        className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:ring-2 focus:ring-kb-emerald-border/30 focus:border-kb-emerald-border"
                      />
                    </label>

                    {submitError && (
                      <div className="p-3.5 rounded-md bg-kb-danger-soft border border-[#B42318]/25 space-y-2">
                        <p className="text-xs font-medium text-kb-danger-text">{submitError}</p>
                        {lastWhatsAppUrl && (
                          <a
                            href={lastWhatsAppUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C]"
                          >
                            Send on WhatsApp Instead
                            <ArrowRight className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full sm:w-auto px-6 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {submitting ? 'Saving Registration...' : 'Submit Registration Request'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
        {/* Mobile App Install Band */}
        <section id="mobile-app" className="bg-[#0F4C3A] text-[#F9F9F7]">
          <div className="max-w-7xl mx-auto px-6 py-12 sm:py-14 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-[#E8F0ED]">
                <Smartphone className="w-3.5 h-3.5" />
                Android &amp; iPhone App
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Install the KingsBridge App on your phone
              </h2>
              <p className="text-sm text-[#E8F0ED]/90 leading-relaxed">
                Runs straight from your home screen and stays 100% synced live with this website — same students, live video classes, whiteboard, grades, ECZ quizzes (works offline), and Mobile Money receipts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <PWAInstallButton alwaysShow label="Install Mobile App" />
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Install the KingsBridge Tuition Center App on your phone (Android or iPhone)!\nOpen: ${LIVE_APP_URL}\n\nTap the browser menu and select "Install app" or "Add to Home Screen".`,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-white/40 text-white rounded-md hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                Share App on WhatsApp
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-kb-canvas border-t border-kb-border">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-sm text-kb-muted">
          <div className="space-y-2">
            <img
              src={ASSETS.logoFull}
              alt="KingsBridge Tuition Center"
              className="h-14 w-auto object-contain"
            />
            <p className="text-xs">© {new Date().getFullYear()} KingsBridge Tuition Center · Monze, Zambia. Founded by {CENTER_CONTACT.founderFullName}.</p>
            <p className="text-[11px] text-kb-muted">Developed by Star Tech Solutions Ltd</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <a href="#programs" className="hover:text-kb-ink">Programs</a>
            <a href="#online-classes" className="hover:text-kb-ink">Online Classes</a>
            <a href="#tutors" className="hover:text-kb-ink">Tutors</a>
            <button type="button" onClick={isSignedIn ? onEnterPortal : onSignIn} className="hover:text-kb-ink cursor-pointer">
              {isSignedIn ? 'Open Portal' : 'Member Sign In'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
