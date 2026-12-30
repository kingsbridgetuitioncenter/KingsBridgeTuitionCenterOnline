import {auth} from './firebase';
import {sanitizeClassroomId} from './classroomService';

export type SfuTrackKind = 'audio' | 'video';
export type SfuTrackPurpose = 'mic' | 'camera' | 'screen';

export interface SfuSessionDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface SfuParticipant {
  uid: string;
  name: string;
  role: string;
  canSpeak: boolean;
  canPublishCamera: boolean;
  forceMuted: boolean;
  removed: boolean;
  handRaised?: boolean;
  hasActiveSession?: boolean;
  connected?: boolean;
  lastSeenAt?: number;
}

export interface SfuPublishedTrack {
  ownerUid: string;
  ownerName: string;
  ownerRole: string;
  sessionId: string;
  trackName: string;
  mid: string;
  kind: SfuTrackKind;
  purpose: SfuTrackPurpose;
  publishedAt: number;
}

export interface SfuTrackResultItem {
  trackName?: string;
  sessionId?: string;
  mid?: string;
  kind?: SfuTrackKind;
  purpose?: SfuTrackPurpose;
  errorCode?: string | null;
  errorDescription?: string | null;
}

export interface SfuTracksMutationResult {
  sessionId: string;
  requiresImmediateRenegotiation: boolean;
  sessionDescription: SfuSessionDescription | null;
  succeededTracks: SfuTrackResultItem[];
  failedTracks: SfuTrackResultItem[];
  trackVersion?: number;
}

export interface SfuTracksListResponse {
  roomId: string;
  trackVersion: number;
  serverTime?: number;
  tracks: SfuPublishedTrack[];
}

export interface SfuJoinResponse {
  ok: boolean;
  role?: string;
  canSpeak?: boolean;
  canPublishCamera?: boolean;
  forceMuted?: boolean;
  removed?: boolean;
  message?: string;
}

export interface SfuCreateSessionResponse {
  sessionId: string;
  previousSessionClosed?: boolean;
}

export interface SfuCloseTracksResponse {
  sessionId: string;
  requiresImmediateRenegotiation: boolean;
  sessionDescription: SfuSessionDescription | null;
  closedMids: string[];
  trackVersion?: number;
}

export class SfuApiError extends Error {
  status: number;
  code: string;
  endpoint: string;

  constructor(message: string, status: number, code: string, endpoint: string) {
    super(message);
    this.name = 'SfuApiError';
    this.status = status;
    this.code = code;
    this.endpoint = endpoint;
  }
}

export function getSfuWorkerUrl(): string {
  const raw = String(import.meta.env.VITE_SFU_WORKER_URL || '').trim();
  if (!raw) return '';
  if (!/^https:\/\//i.test(raw) && !/^http:\/\/localhost(?::\d+)?(?:\/|$)/i.test(raw)) {
    return '';
  }
  return raw.replace(/\/+$/, '');
}

export function isSfuConfigured(): boolean {
  return Boolean(getSfuWorkerUrl());
}

/**
 * Serializes all async SFU mutations targeting the same sessionId
 * so Cloudflare Realtime SFU never receives overlapping SDP updates.
 */
export class SfuSessionQueue {
  private tails = new Map<string, Promise<unknown>>();

  run<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
    const key = sessionId || '__default__';
    const prev = this.tails.get(key) || Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.tails.set(
      key,
      next.finally(() => {
        if (this.tails.get(key) === next) {
          this.tails.delete(key);
        }
      }),
    );
    return next;
  }

  clear(sessionId: string): void {
    this.tails.delete(sessionId);
  }
}

let cachedIdToken = '';
let cachedIdTokenUid = '';

async function getFirebaseIdToken(forceRefresh = false): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    cachedIdToken = '';
    cachedIdTokenUid = '';
    throw new SfuApiError(
      'Please sign in through the portal before joining the live classroom.',
      401,
      'NOT_SIGNED_IN',
      'auth',
    );
  }
  const token = await currentUser.getIdToken(forceRefresh);
  cachedIdToken = token;
  cachedIdTokenUid = currentUser.uid;
  return token;
}

function parseTrackMutationResponse(
  fallbackSessionId: string,
  data: Record<string, unknown>,
): SfuTracksMutationResult {
  const rawTracks = Array.isArray(data.tracks) ? data.tracks : [];
  const succeededTracks: SfuTrackResultItem[] = [];
  const failedTracks: SfuTrackResultItem[] = [];

  for (const item of rawTracks) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const normalized: SfuTrackResultItem = {
      trackName: typeof t.trackName === 'string' ? t.trackName : undefined,
      sessionId: typeof t.sessionId === 'string' ? t.sessionId : undefined,
      mid: typeof t.mid === 'string' ? t.mid : undefined,
      kind: t.kind === 'audio' || t.kind === 'video' ? t.kind : undefined,
      purpose:
        t.purpose === 'mic' || t.purpose === 'camera' || t.purpose === 'screen'
          ? t.purpose
          : undefined,
      errorCode: typeof t.errorCode === 'string' ? t.errorCode : null,
      errorDescription: typeof t.errorDescription === 'string' ? t.errorDescription : null,
    };
    if (normalized.errorCode || normalized.errorDescription) {
      failedTracks.push(normalized);
    } else {
      succeededTracks.push(normalized);
    }
  }

  const sdRaw = data.sessionDescription;
  let sessionDescription: SfuSessionDescription | null = null;
  if (sdRaw && typeof sdRaw === 'object') {
    const sd = sdRaw as Record<string, unknown>;
    if ((sd.type === 'offer' || sd.type === 'answer') && typeof sd.sdp === 'string' && sd.sdp) {
      sessionDescription = {type: sd.type, sdp: sd.sdp};
    }
  }

  return {
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : fallbackSessionId,
    requiresImmediateRenegotiation: Boolean(data.requiresImmediateRenegotiation),
    sessionDescription,
    succeededTracks,
    failedTracks,
    trackVersion: typeof data.trackVersion === 'number' ? data.trackVersion : undefined,
  };
}

async function sfuRequest<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PUT';
    body?: unknown;
    sendEmptyBody?: boolean;
    requiresAuth?: boolean;
    retriedAuth?: boolean;
  },
): Promise<T> {
  const baseUrl = getSfuWorkerUrl();
  if (!baseUrl) {
    throw new SfuApiError(
      'SFU Worker URL is not configured (VITE_SFU_WORKER_URL).',
      0,
      'MISSING_WORKER_URL',
      path,
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.requiresAuth !== false) {
    const token = await getFirebaseIdToken(Boolean(options.retriedAuth));
    headers.Authorization = `Bearer ${token}`;
  }

  let body: BodyInit | undefined;
  if (!options.sendEmptyBody && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let resp: Response;
  try {
    resp = await fetch(`${baseUrl}${path}`, {
      method: options.method,
      headers,
      body,
      cache: 'no-store',
    });
  } catch {
    throw new SfuApiError(
      'Could not reach the Cloudflare SFU Worker. Check your connection and Worker CORS settings.',
      0,
      'NETWORK_ERROR',
      path,
    );
  }

  if (resp.status === 401 && options.requiresAuth !== false && !options.retriedAuth) {
    return sfuRequest<T>(path, {...options, retriedAuth: true});
  }

  const contentType = resp.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? ((await resp.json().catch(() => ({}))) as Record<string, unknown>)
    : ({} as Record<string, unknown>);

  if (!resp.ok) {
    const serverMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error.trim()
        : typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : '';
    const serverCode = typeof data.code === 'string' ? data.code : '';

    if (resp.status === 404 && path.includes('/sfu/')) {
      throw new SfuApiError(
        `Cloudflare SFU endpoint ${path} is temporarily unavailable. Please click Retry SFU to reconnect.`,
        404,
        'SFU_ENDPOINT_MISSING',
        path,
      );
    }
    if (resp.status === 404 && path.endsWith('/camera')) {
      throw new SfuApiError(
        'Worker camera permission endpoint (/camera) is not deployed yet on vptu-live-classroom.',
        404,
        'CAMERA_ENDPOINT_MISSING',
        path,
      );
    }
    if (resp.status === 403) {
      throw new SfuApiError(
        serverMsg || 'You do not have permission for this classroom action.',
        403,
        serverCode || 'FORBIDDEN',
        path,
      );
    }
    throw new SfuApiError(
      serverMsg || `SFU Worker returned HTTP ${resp.status} for ${path}.`,
      resp.status,
      serverCode || `HTTP_${resp.status}`,
      path,
    );
  }

  return data as T;
}

function roomApiPath(rawRoomId: string, suffix: string): string {
  const roomId = sanitizeClassroomId(rawRoomId);
  return `/api/rooms/${encodeURIComponent(roomId)}${suffix}`;
}

export function makeTrackName(prefix: SfuTrackPurpose, uid: string): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'user';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${cleanUid}-${Date.now().toString(36)}-${rand}`.slice(0, 80);
}

export async function checkSfuHealth(): Promise<{ok: boolean; raw: Record<string, unknown>}> {
  const raw = await sfuRequest<Record<string, unknown>>('/health', {
    method: 'GET',
    requiresAuth: false,
  });
  return {ok: true, raw};
}

export async function registerSfuRoom(
  rawRoomId: string,
  payload: {subject: string; courseTitle: string},
): Promise<Record<string, unknown>> {
  return sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/register'), {
    method: 'POST',
    body: {
      subject: payload.subject.slice(0, 80),
      courseTitle: payload.courseTitle.slice(0, 120),
    },
  });
}

export async function joinSfuRoom(
  rawRoomId: string,
  payload: {subject?: string; courseTitle?: string} = {},
): Promise<SfuJoinResponse> {
  const data = await sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/join'), {
    method: 'POST',
    body: {
      ...(payload.subject ? {subject: payload.subject.slice(0, 80)} : {}),
      ...(payload.courseTitle ? {courseTitle: payload.courseTitle.slice(0, 120)} : {}),
    },
  });
  return {
    ok: data.ok !== false,
    role: typeof data.role === 'string' ? data.role : undefined,
    canSpeak: typeof data.canSpeak === 'boolean' ? data.canSpeak : undefined,
    canPublishCamera: typeof data.canPublishCamera === 'boolean' ? data.canPublishCamera : undefined,
    forceMuted: typeof data.forceMuted === 'boolean' ? data.forceMuted : undefined,
    removed: typeof data.removed === 'boolean' ? data.removed : undefined,
    message: typeof data.message === 'string' ? data.message : undefined,
  };
}

export async function leaveSfuRoom(rawRoomId: string): Promise<void> {
  await sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/leave'), {
    method: 'POST',
    body: {},
  }).catch(() => {
    // Non-fatal cleanup when closing tab
  });
}

/**
 * Fires a synchronous keepalive POST /leave using the cached ID token so
 * browsers actually send the leave request during pagehide / beforeunload.
 */
export function leaveSfuRoomBeacon(rawRoomId: string): void {
  const baseUrl = getSfuWorkerUrl();
  const currentUid = auth.currentUser?.uid || '';
  if (!baseUrl || !cachedIdToken || (currentUid && cachedIdTokenUid !== currentUid)) {
    return;
  }
  try {
    void fetch(`${baseUrl}${roomApiPath(rawRoomId, '/leave')}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cachedIdToken}`,
      },
      body: '{}',
      keepalive: true,
      cache: 'no-store',
    }).catch(() => {});
  } catch {
    // Non-fatal unload cleanup
  }
}

export async function fetchSfuParticipants(rawRoomId: string): Promise<SfuParticipant[]> {
  const data = await sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/participants'), {
    method: 'POST',
    body: {},
  });
  const list = Array.isArray(data.participants) ? data.participants : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((p) => ({
      uid: String(p.uid || p.userId || ''),
      name: String(p.name || 'Member'),
      role: String(p.role || 'student'),
      canSpeak: Boolean(p.canSpeak),
      canPublishCamera: Boolean(p.canPublishCamera),
      forceMuted: Boolean(p.forceMuted),
      removed: Boolean(p.removed),
      handRaised: typeof p.handRaised === 'boolean' ? p.handRaised : undefined,
      hasActiveSession:
        typeof p.hasActiveSession === 'boolean'
          ? p.hasActiveSession
          : Boolean(p.activeSessionId),
      connected: typeof p.connected === 'boolean' ? p.connected : undefined,
      lastSeenAt: typeof p.lastSeenAt === 'number' ? p.lastSeenAt : undefined,
    }))
    .filter((p) => Boolean(p.uid));
}

export async function setSfuSpeakingPermission(
  rawRoomId: string,
  targetUid: string,
  allow: boolean,
): Promise<Record<string, unknown>> {
  return sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/speak'), {
    method: 'POST',
    body: {
      targetUid,
      allow: Boolean(allow),
      canSpeak: Boolean(allow),
      forceMuted: !allow,
    },
  });
}

export async function setSfuCameraPermission(
  rawRoomId: string,
  targetUid: string,
  allowCamera: boolean,
): Promise<Record<string, unknown>> {
  return sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/camera'), {
    method: 'POST',
    body: {
      targetUid,
      allowCamera: Boolean(allowCamera),
    },
  });
}

export async function removeSfuParticipant(
  rawRoomId: string,
  targetUid: string,
): Promise<Record<string, unknown>> {
  return sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/remove'), {
    method: 'POST',
    body: {targetUid},
  });
}

/**
 * Calls the Worker endpoint that proxies Cloudflare POST /sessions/new
 * with NO request body.
 */
export async function createSfuSession(rawRoomId: string): Promise<SfuCreateSessionResponse> {
  const data = await sfuRequest<Record<string, unknown>>(roomApiPath(rawRoomId, '/sfu/session'), {
    method: 'POST',
    sendEmptyBody: true,
  });
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
  if (!sessionId) {
    throw new SfuApiError(
      'SFU Worker did not return a sessionId.',
      502,
      'INVALID_SESSION_RESPONSE',
      '/sfu/session',
    );
  }
  return {
    sessionId,
    previousSessionClosed: Boolean(data.previousSessionClosed),
  };
}

export async function fetchSfuPublishedTracks(
  rawRoomId: string,
  sinceVersion?: number,
): Promise<SfuTracksListResponse> {
  const qs =
    typeof sinceVersion === 'number' && Number.isFinite(sinceVersion)
      ? `?sinceVersion=${Math.floor(sinceVersion)}`
      : '';
  const data = await sfuRequest<Record<string, unknown>>(
    roomApiPath(rawRoomId, `/sfu/tracks${qs}`),
    {method: 'GET'},
  );
  const rawTracks = Array.isArray(data.tracks) ? data.tracks : [];
  const tracks: SfuPublishedTrack[] = rawTracks
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((t) => ({
      ownerUid: String(t.ownerUid || ''),
      ownerName: String(t.ownerName || 'Presenter'),
      ownerRole: String(t.ownerRole || 'student'),
      sessionId: String(t.sessionId || ''),
      trackName: String(t.trackName || ''),
      mid: String(t.mid || ''),
      kind: (t.kind === 'video' ? 'video' : 'audio') as SfuTrackKind,
      purpose: (
        t.purpose === 'camera' || t.purpose === 'screen' ? t.purpose : 'mic'
      ) as SfuTrackPurpose,
      publishedAt: typeof t.publishedAt === 'number' ? t.publishedAt : Date.now(),
    }))
    .filter((t) => Boolean(t.sessionId && t.trackName));

  return {
    roomId: typeof data.roomId === 'string' ? data.roomId : sanitizeClassroomId(rawRoomId),
    trackVersion: typeof data.trackVersion === 'number' ? data.trackVersion : 0,
    serverTime: typeof data.serverTime === 'number' ? data.serverTime : undefined,
    tracks,
  };
}

export async function publishSfuTracks(
  rawRoomId: string,
  payload: {
    sessionId: string;
    sessionDescription: SfuSessionDescription;
    tracks: Array<{
      mid: string;
      kind: SfuTrackKind;
      purpose: SfuTrackPurpose;
      trackName: string;
    }>;
  },
): Promise<SfuTracksMutationResult> {
  const data = await sfuRequest<Record<string, unknown>>(
    roomApiPath(rawRoomId, '/sfu/tracks/publish'),
    {
      method: 'POST',
      body: {
        sessionId: payload.sessionId,
        sessionDescription: payload.sessionDescription,
        tracks: payload.tracks.map((t) => ({
          mid: t.mid,
          kind: t.kind,
          purpose: t.purpose,
          trackName: t.trackName,
        })),
      },
    },
  );
  return parseTrackMutationResponse(payload.sessionId, data);
}

export async function subscribeSfuTracks(
  rawRoomId: string,
  payload: {
    sessionId: string;
    tracks: Array<{sessionId: string; trackName: string}>;
  },
): Promise<SfuTracksMutationResult> {
  const data = await sfuRequest<Record<string, unknown>>(
    roomApiPath(rawRoomId, '/sfu/tracks/subscribe'),
    {
      method: 'POST',
      body: {
        sessionId: payload.sessionId,
        tracks: payload.tracks.slice(0, 64),
      },
    },
  );
  return parseTrackMutationResponse(payload.sessionId, data);
}

export async function renegotiateSfuSession(
  rawRoomId: string,
  payload: {sessionId: string; sessionDescription: SfuSessionDescription},
): Promise<{sessionId: string; ok: boolean}> {
  const data = await sfuRequest<Record<string, unknown>>(
    roomApiPath(rawRoomId, '/sfu/renegotiate'),
    {
      method: 'PUT',
      body: {
        sessionId: payload.sessionId,
        sessionDescription: payload.sessionDescription,
      },
    },
  );
  return {
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : payload.sessionId,
    ok: data.ok !== false,
  };
}

export async function closeSfuTracks(
  rawRoomId: string,
  payload: {
    sessionId: string;
    mids: string[];
    force: boolean;
    sessionDescription?: SfuSessionDescription;
  },
): Promise<SfuCloseTracksResponse> {
  const body: Record<string, unknown> = {
    sessionId: payload.sessionId,
    force: payload.force,
    tracks: payload.mids.map((mid) => ({mid})),
  };
  if (!payload.force && payload.sessionDescription) {
    body.sessionDescription = payload.sessionDescription;
  }
  const data = await sfuRequest<Record<string, unknown>>(
    roomApiPath(rawRoomId, '/sfu/tracks/close'),
    {
      method: 'PUT',
      body,
    },
  );
  const sdRaw = data.sessionDescription;
  let sessionDescription: SfuSessionDescription | null = null;
  if (sdRaw && typeof sdRaw === 'object') {
    const sd = sdRaw as Record<string, unknown>;
    if ((sd.type === 'offer' || sd.type === 'answer') && typeof sd.sdp === 'string' && sd.sdp) {
      sessionDescription = {type: sd.type, sdp: sd.sdp};
    }
  }
  return {
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : payload.sessionId,
    requiresImmediateRenegotiation: Boolean(data.requiresImmediateRenegotiation),
    sessionDescription,
    closedMids: Array.isArray(data.closedMids) ? data.closedMids.map(String) : payload.mids,
    trackVersion: typeof data.trackVersion === 'number' ? data.trackVersion : undefined,
  };
}

export function waitForLocalIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 3500,
): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate) finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}
