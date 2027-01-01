const SCHOOL_MODE_KEY = 'kb_school_mode_v2';
const LEGACY_SCHOOL_MODE_KEY = 'kb_school_mode_v1';
const DEFAULT_TITLE = 'KingsBridge Tuition Center — Monze, Zambia | ECZ & Online Classes';
const DEFAULT_APPLE_TITLE = 'KingsBridge';

interface StoredSchoolMode {
  active: boolean;
  schoolName?: string;
}

export function readStoredSchoolMode(): StoredSchoolMode | null {
  try {
    window.localStorage.removeItem(LEGACY_SCHOOL_MODE_KEY);
    const raw = window.localStorage.getItem(SCHOOL_MODE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSchoolMode>;
    if (parsed && parsed.active === true) {
      return {
        active: true,
        schoolName: typeof parsed.schoolName === 'string' ? parsed.schoolName.slice(0, 120) : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredSchoolMode(schoolName?: string): void {
  try {
    window.localStorage.removeItem(LEGACY_SCHOOL_MODE_KEY);
    const existing = readStoredSchoolMode();
    const cleanName = (schoolName || existing?.schoolName || '').trim().slice(0, 120);
    const payload: StoredSchoolMode = cleanName ? {active: true, schoolName: cleanName} : {active: true};
    window.localStorage.setItem(SCHOOL_MODE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function clearStoredSchoolMode(): void {
  try {
    window.localStorage.removeItem(LEGACY_SCHOOL_MODE_KEY);
    window.localStorage.removeItem(SCHOOL_MODE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function buildSchoolAppUrl(schoolName?: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const clean = (schoolName || '').trim();
  return clean
    ? `${base}?view=school&name=${encodeURIComponent(clean)}`
    : `${base}?view=school`;
}

function getBaseHref(): string {
  const baseUrl = import.meta.env.BASE_URL || '/';
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

/**
 * Switches the document manifest, tab title, and iOS home-screen title between
 * the standalone School Report Cards portal and the main KingsBridge app.
 */
export function applySchoolModeDocumentMeta(active: boolean, schoolName?: string): void {
  if (typeof document === 'undefined') return;
  const baseHref = getBaseHref();
  const manifestHref = active
    ? `${baseHref}school-manifest.json`
    : `${baseHref}manifest.webmanifest`;

  let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    document.head.appendChild(manifestLink);
  }
  if (manifestLink.getAttribute('href') !== manifestHref) {
    manifestLink.setAttribute('href', manifestHref);
  }

  const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (active) {
    const clean = (schoolName || '').trim();
    document.title = clean ? `${clean} — Report Cards` : 'School Report Cards';
    if (appleTitle) {
      appleTitle.setAttribute('content', clean ? clean.slice(0, 12) : 'Reports');
    }
  } else {
    document.title = DEFAULT_TITLE;
    if (appleTitle) {
      appleTitle.setAttribute('content', DEFAULT_APPLE_TITLE);
    }
  }
}
