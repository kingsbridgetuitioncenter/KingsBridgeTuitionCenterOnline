import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {db} from './firebase';
import {sanitizeClassroomId} from './classroomService';

export interface VideoPeerPresence {
  uid: string;
  name: string;
  role: string;
  audioOnly: boolean;
  micMuted: boolean;
  camOff: boolean;
  updatedAt: number;
}

export interface WebRtcSignalDoc {
  id: string;
  fromUid: string;
  toUid: string;
  fromName: string;
  fromRole: string;
  type: 'offer' | 'answer' | 'hangup';
  sdp: string;
  createdAt: number;
}

export type IceCandidateType = 'relay' | 'srflx' | 'prflx' | 'host' | 'unknown';

export interface TurnIceConfig {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  provider: 'cloudflare' | 'metered' | 'custom' | 'none';
  transports: {udp: boolean; tcp: boolean; tls: boolean};
  fetchedAt: number;
  expiresAt: number;
  source: 'api' | 'fallback-stun';
  message?: string;
}

export interface SelectedIcePairDetails {
  type: IceCandidateType;
  protocol: string;
  localType: string;
  remoteType: string;
}

export interface IceGatherReport {
  host: number;
  srflx: number;
  relay: number;
  relayProtocols: string[];
  timedOut: boolean;
}

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
  {urls: 'stun:stun.l.google.com:5349'},
  {urls: 'stun:stun.cloudflare.com:3478'},
];

let cachedTurnConfig: TurnIceConfig | null = null;
let inflightTurnFetch: Promise<TurnIceConfig> | null = null;

function resolveTurnApiUrl(): string {
  const custom = import.meta.env.VITE_TURN_API_URL;
  if (typeof custom === 'string' && custom.trim()) {
    const trimmed = custom.trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/')) {
      return trimmed;
    }
  }
  return '/api/turn-credentials';
}

function makeStunFallbackConfig(message: string): TurnIceConfig {
  const now = Date.now();
  return {
    iceServers: DEFAULT_STUN_SERVERS,
    turnConfigured: false,
    provider: 'none',
    transports: {udp: false, tcp: false, tls: false},
    fetchedAt: now,
    expiresAt: now + 60_000,
    source: 'fallback-stun',
    message,
  };
}

export function getCachedTurnIceConfig(): TurnIceConfig {
  if (cachedTurnConfig && Date.now() < cachedTurnConfig.expiresAt) {
    return cachedTurnConfig;
  }
  return makeStunFallbackConfig('TURN configuration has not been fetched yet.');
}

export async function fetchTurnIceConfig(forceRefresh = false): Promise<TurnIceConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedTurnConfig && now < cachedTurnConfig.expiresAt - 60_000) {
    return cachedTurnConfig;
  }
  if (!forceRefresh && inflightTurnFetch) {
    return inflightTurnFetch;
  }

  const promise = (async () => {
    const url = resolveTurnApiUrl();
    try {
      const resp = await fetch(url, {
        method: 'GET',
        headers: {Accept: 'application/json'},
        cache: 'no-store',
      });
      if (!resp.ok) {
        const cfg = makeStunFallbackConfig(
          resp.status === 404
            ? 'No backend TURN endpoint found at /api/turn-credentials (static hosting).'
            : `TURN endpoint returned HTTP ${resp.status}.`,
        );
        cachedTurnConfig = cfg;
        return cfg;
      }
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const cfg = makeStunFallbackConfig(
          'No backend TURN endpoint available (received HTML instead of JSON).',
        );
        cachedTurnConfig = cfg;
        return cfg;
      }
      const data = (await resp.json()) as {
        iceServers?: RTCIceServer[];
        turnConfigured?: boolean;
        provider?: 'cloudflare' | 'metered' | 'custom' | 'none';
        transports?: {udp?: boolean; tcp?: boolean; tls?: boolean};
        expiresInSeconds?: number;
        message?: string;
      };
      const iceServers = Array.isArray(data.iceServers) && data.iceServers.length > 0
        ? data.iceServers
        : DEFAULT_STUN_SERVERS;
      const ttlMs = Math.max(60, Number(data.expiresInSeconds || 0)) * 1000;
      const fetchedAt = Date.now();
      const cfg: TurnIceConfig = {
        iceServers,
        turnConfigured: Boolean(data.turnConfigured),
        provider: data.provider || 'none',
        transports: {
          udp: Boolean(data.transports?.udp),
          tcp: Boolean(data.transports?.tcp),
          tls: Boolean(data.transports?.tls),
        },
        fetchedAt,
        expiresAt: fetchedAt + (data.turnConfigured ? Math.min(ttlMs, 12 * 3600 * 1000) : 60_000),
        source: 'api',
        message: data.message,
      };
      cachedTurnConfig = cfg;
      return cfg;
    } catch {
      const cfg = makeStunFallbackConfig(
        'Could not reach backend /api/turn-credentials endpoint. Using STUN-only direct connection.',
      );
      cachedTurnConfig = cfg;
      return cfg;
    } finally {
      inflightTurnFetch = null;
    }
  })();

  inflightTurnFetch = promise;
  return promise;
}

export function buildRtcConfiguration(config: TurnIceConfig, relayOnly = false): RTCConfiguration {
  const enforceRelay = relayOnly && config.turnConfigured;
  const iceServers = enforceRelay
    ? config.iceServers.filter((s) => {
        const list = Array.isArray(s.urls) ? s.urls : [s.urls];
        return list.some((u) => /^turns?:/i.test(String(u)));
      })
    : config.iceServers;

  return {
    iceCandidatePoolSize: 4,
    iceTransportPolicy: enforceRelay ? 'relay' : 'all',
    iceServers: iceServers.length > 0 ? iceServers : DEFAULT_STUN_SERVERS,
  };
}

export function hasCustomTurnConfig(): boolean {
  return Boolean(cachedTurnConfig?.turnConfigured);
}

export function getRtcConfiguration(relayOnly = false): RTCConfiguration {
  return buildRtcConfiguration(getCachedTurnIceConfig(), relayOnly);
}

export function sdpHasRelayCandidate(sdp: string): boolean {
  return /\styp\s+relay\b/i.test(sdp);
}

export function sdpHasAnyCandidate(sdp: string): boolean {
  return /^a=candidate:/im.test(sdp);
}

export const ICE_SERVERS: RTCConfiguration = getRtcConfiguration(false);

export async function getSelectedIcePairDetails(pc: RTCPeerConnection): Promise<SelectedIcePairDetails> {
  const empty: SelectedIcePairDetails = {type: 'unknown', protocol: '', localType: '', remoteType: ''};
  try {
    const stats = await pc.getStats();
    type PairReport = {localCandidateId?: string; remoteCandidateId?: string; nominated?: boolean; state?: string};
    type CandidateInfo = {candidateType: string; protocol: string};
    let activePair: PairReport | undefined;
    const candidates = new Map<string, CandidateInfo>();

    stats.forEach((report) => {
      if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
        const r = report as {candidateType?: string; protocol?: string; relayProtocol?: string};
        if (r.candidateType) {
          candidates.set(report.id, {
            candidateType: r.candidateType,
            protocol: r.relayProtocol || r.protocol || '',
          });
        }
      } else if (report.type === 'candidate-pair') {
        const pair = report as PairReport;
        if (pair.state === 'succeeded' && (pair.nominated || !activePair)) {
          activePair = pair;
        }
      } else if (report.type === 'transport') {
        const transport = report as {selectedCandidatePairId?: string};
        if (transport.selectedCandidatePairId) {
          const selected = stats.get(transport.selectedCandidatePairId) as PairReport | undefined;
          if (selected) {
            activePair = selected;
          }
        }
      }
    });

    const chosen: PairReport | undefined = activePair;
    if (!chosen) return empty;
    const localInfo = chosen.localCandidateId ? candidates.get(chosen.localCandidateId) : undefined;
    const remoteInfo = chosen.remoteCandidateId ? candidates.get(chosen.remoteCandidateId) : undefined;
    const localType = localInfo?.candidateType || '';
    const remoteType = remoteInfo?.candidateType || '';
    const protocol = localInfo?.protocol || remoteInfo?.protocol || '';

    let type: IceCandidateType = 'unknown';
    if (localType === 'relay' || remoteType === 'relay') type = 'relay';
    else if (localType === 'srflx' || remoteType === 'srflx') type = 'srflx';
    else if (localType === 'prflx' || remoteType === 'prflx') type = 'prflx';
    else if (localType === 'host' || remoteType === 'host') type = 'host';
    return {type, protocol, localType, remoteType};
  } catch {
    return empty;
  }
}

export async function getSelectedIceCandidateType(pc: RTCPeerConnection): Promise<IceCandidateType> {
  const details = await getSelectedIcePairDetails(pc);
  return details.type;
}

function tsToMillis(raw: unknown): number {
  const ts = raw as Timestamp | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return Date.now();
}

export function subscribeToVideoPeers(
  rawRoomId: string,
  onPeers: (peers: VideoPeerPresence[]) => void,
  onError?: (msg: string) => void,
): Unsubscribe {
  const roomId = sanitizeClassroomId(rawRoomId);
  const q = query(collection(db, 'classRooms', roomId, 'videoPeers'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const peers: VideoPeerPresence[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          name: String(data.name || 'Member'),
          role: String(data.role || 'Learner'),
          audioOnly: Boolean(data.audioOnly),
          micMuted: Boolean(data.micMuted),
          camOff: Boolean(data.camOff),
          updatedAt: tsToMillis(data.updatedAt),
        };
      });
      onPeers(peers);
    },
    (err) => {
      console.error('Video peers listener error:', err);
      onError?.('Could not sync active video participants.');
    },
  );
}

export async function upsertVideoPeer(
  rawRoomId: string,
  peer: {uid: string; name: string; role: string; audioOnly: boolean; micMuted: boolean; camOff: boolean},
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  await setDoc(doc(db, 'classRooms', roomId, 'videoPeers', peer.uid), {
    uid: peer.uid,
    name: (peer.name || 'Member').slice(0, 80),
    role: (peer.role || 'Learner').slice(0, 40),
    audioOnly: Boolean(peer.audioOnly),
    micMuted: Boolean(peer.micMuted),
    camOff: Boolean(peer.camOff),
    updatedAt: serverTimestamp(),
  });
}

export async function removeVideoPeer(rawRoomId: string, uid: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'videoPeers', uid));
  } catch {
    // Non-fatal cleanup
  }
}

export function subscribeToIncomingSignals(
  rawRoomId: string,
  myUid: string,
  onSignal: (signal: WebRtcSignalDoc) => void,
  onError?: (msg: string) => void,
): Unsubscribe {
  const roomId = sanitizeClassroomId(rawRoomId);
  const q = query(
    collection(db, 'classRooms', roomId, 'signals'),
    where('toUid', '==', myUid),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        const data = change.doc.data();
        const sigType = data.type;
        if (sigType !== 'offer' && sigType !== 'answer' && sigType !== 'hangup') continue;
        onSignal({
          id: change.doc.id,
          fromUid: String(data.fromUid || ''),
          toUid: String(data.toUid || ''),
          fromName: String(data.fromName || 'Member'),
          fromRole: String(data.fromRole || 'Learner'),
          type: sigType,
          sdp: String(data.sdp || ''),
          createdAt: tsToMillis(data.createdAt),
        });
      }
    },
    (err) => {
      console.error('Signal listener error:', err);
      onError?.('Could not connect to live video signaling.');
    },
  );
}

export async function sendWebRtcSignal(
  rawRoomId: string,
  payload: {
    fromUid: string;
    toUid: string;
    fromName: string;
    fromRole: string;
    type: 'offer' | 'answer' | 'hangup';
    sdp: string;
  },
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const signalId = `sig-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'classRooms', roomId, 'signals', signalId), {
    fromUid: payload.fromUid,
    toUid: payload.toUid,
    fromName: (payload.fromName || 'Member').slice(0, 80),
    fromRole: (payload.fromRole || 'Learner').slice(0, 40),
    type: payload.type,
    sdp: payload.sdp.slice(0, 24000),
    createdAt: serverTimestamp(),
  });
}

export async function deleteWebRtcSignal(rawRoomId: string, signalId: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'signals', signalId));
  } catch {
    // Non-fatal cleanup
  }
}

export function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 7000,
  preferRelay = false,
  expectRelay = false,
): Promise<IceGatherReport> {
  const report: IceGatherReport = {host: 0, srflx: 0, relay: 0, relayProtocols: [], timedOut: false};
  if (pc.iceGatheringState === 'complete') {
    const sdp = pc.localDescription?.sdp || '';
    report.host = (sdp.match(/\styp\s+host\b/gi) || []).length;
    report.srflx = (sdp.match(/\styp\s+srflx\b/gi) || []).length;
    report.relay = (sdp.match(/\styp\s+relay\b/gi) || []).length;
    return Promise.resolve(report);
  }
  return new Promise((resolve) => {
    let settled = false;
    let graceTimer: number | null = null;
    const protoSet = new Set<string>();
    const finish = (timedOut = false) => {
      if (settled) return;
      settled = true;
      report.timedOut = timedOut;
      report.relayProtocols = Array.from(protoSet);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      window.clearTimeout(timer);
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      resolve(report);
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish(false);
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate) {
        finish(false);
        return;
      }
      const candStr = event.candidate.candidate || '';
      if (candStr.includes(' typ relay ')) {
        report.relay += 1;
        const parts = candStr.split(/\s+/);
        if (parts[2]) protoSet.add(parts[2].toLowerCase());
        if (graceTimer !== null) window.clearTimeout(graceTimer);
        graceTimer = window.setTimeout(() => finish(false), 600);
      } else if (candStr.includes(' typ srflx ')) {
        report.srflx += 1;
        if (!preferRelay && report.relay === 0 && report.srflx === 1) {
          if (graceTimer !== null) window.clearTimeout(graceTimer);
          // Give TURN time to allocate when TURN is configured; finish fast when STUN-only
          graceTimer = window.setTimeout(() => finish(false), expectRelay ? 4500 : 600);
        }
      } else if (candStr.includes(' typ host ')) {
        report.host += 1;
      }
    };
    const timer = window.setTimeout(() => finish(true), timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}
