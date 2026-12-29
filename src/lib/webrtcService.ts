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

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
  {urls: 'stun:stun.cloudflare.com:3478'},
];

// Temporary shared public OpenRelay fallback used ONLY when dedicated VITE_TURN_* env vars
// are not configured. Public OpenRelay servers are rate-limited and often congested/blocked
// on mobile carrier CGNAT networks (MTN, Airtel, Zamtel). Configure dedicated TURN credentials
// (e.g. Metered.ca or Cloudflare TURN) via VITE_TURN_URLS, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL.
const FALLBACK_PUBLIC_TURN_SERVERS: RTCIceServer[] = [
  {urls: 'stun:openrelay.metered.ca:80'},
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turns:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

function getEnvString(key: 'VITE_TURN_URLS' | 'VITE_TURN_USERNAME' | 'VITE_TURN_CREDENTIAL'): string {
  const raw = import.meta.env[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

function getConfiguredTurnServers(): RTCIceServer[] {
  const rawUrls = getEnvString('VITE_TURN_URLS');
  if (!rawUrls) return [];
  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (urls.length === 0) return [];

  const username = getEnvString('VITE_TURN_USERNAME');
  const credential = getEnvString('VITE_TURN_CREDENTIAL');
  const servers: RTCIceServer[] = [];

  for (const rawUrl of urls) {
    const url = rawUrl.trim();
    if (!url) continue;
    if (url.startsWith('stun:') || url.startsWith('stuns:')) {
      servers.push({urls: url});
    } else if (url.startsWith('turn:') || url.startsWith('turns:')) {
      if (username && credential) {
        servers.push({urls: url, username, credential});
      }
    } else if (username && credential) {
      // If user pasted a bare host:port (e.g. free.expressturn.com:3478), configure both UDP and TCP
      servers.push({urls: `turn:${url}`, username, credential});
      if (!url.includes('transport=')) {
        servers.push({urls: `turn:${url}?transport=tcp`, username, credential});
      }
    }
  }
  return servers;
}

export function hasCustomTurnConfig(): boolean {
  return getConfiguredTurnServers().some((server) => {
    const u = Array.isArray(server.urls) ? server.urls[0] || '' : server.urls;
    return u.startsWith('turn:') || u.startsWith('turns:');
  });
}

export function getRtcConfiguration(relayOnly = false): RTCConfiguration {
  const customTurn = getConfiguredTurnServers();
  const hasCustomTurn = customTurn.some((server) => {
    const u = Array.isArray(server.urls) ? server.urls[0] || '' : server.urls;
    return u.startsWith('turn:') || u.startsWith('turns:');
  });
  // Only force strict relay-only mode when dedicated TURN credentials are configured.
  // Anonymous public OpenRelay frequently rejects/times out, so forcing relay-only without
  // a working TURN server drops ALL candidates (even STUN/direct ones that might succeed).
  const enforceRelayOnly = relayOnly && hasCustomTurn;
  const iceServers: RTCIceServer[] = [
    ...(enforceRelayOnly ? [] : DEFAULT_STUN_SERVERS),
    ...(customTurn.length > 0 ? customTurn : FALLBACK_PUBLIC_TURN_SERVERS),
  ];

  return {
    iceCandidatePoolSize: 4,
    iceTransportPolicy: enforceRelayOnly ? 'relay' : 'all',
    iceServers,
  };
}

export function sdpHasRelayCandidate(sdp: string): boolean {
  return /\styp\s+relay\b/i.test(sdp);
}

export function sdpHasAnyCandidate(sdp: string): boolean {
  return /^a=candidate:/im.test(sdp);
}

export const ICE_SERVERS: RTCConfiguration = getRtcConfiguration(false);

export async function getSelectedIceCandidateType(pc: RTCPeerConnection): Promise<IceCandidateType> {
  try {
    const stats = await pc.getStats();
    type PairReport = {localCandidateId?: string; remoteCandidateId?: string; nominated?: boolean; state?: string};
    let activePair: PairReport | undefined;
    const candidates = new Map<string, string>();

    stats.forEach((report) => {
      if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
        const candidateType = (report as {candidateType?: string}).candidateType;
        if (candidateType) {
          candidates.set(report.id, candidateType);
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
    if (!chosen) return 'unknown';
    const localType = chosen.localCandidateId ? candidates.get(chosen.localCandidateId) : undefined;
    const remoteType = chosen.remoteCandidateId ? candidates.get(chosen.remoteCandidateId) : undefined;
    if (localType === 'relay' || remoteType === 'relay') return 'relay';
    if (localType === 'srflx' || remoteType === 'srflx') return 'srflx';
    if (localType === 'prflx' || remoteType === 'prflx') return 'prflx';
    if (localType === 'host' || remoteType === 'host') return 'host';
    return 'unknown';
  } catch {
    return 'unknown';
  }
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
): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let hasRelay = false;
    let hasSrflx = false;
    let graceTimer: number | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      window.clearTimeout(timer);
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate) {
        finish();
        return;
      }
      const candStr = event.candidate.candidate || '';
      if (candStr.includes(' typ relay ')) {
        // Relay candidate gathered — short grace to include backup TCP/TLS relay then proceed immediately
        hasRelay = true;
        if (graceTimer !== null) window.clearTimeout(graceTimer);
        graceTimer = window.setTimeout(finish, 500);
      } else if (!preferRelay && !hasRelay && !hasSrflx && candStr.includes(' typ srflx ')) {
        // On 3G/4G mobile data, TURN allocation often takes 2–6s after STUN srflx arrives.
        // Wait up to 4.5s more (capped by timeoutMs) so relay candidates actually make it into the SDP.
        hasSrflx = true;
        if (graceTimer !== null) window.clearTimeout(graceTimer);
        graceTimer = window.setTimeout(finish, 4500);
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}
