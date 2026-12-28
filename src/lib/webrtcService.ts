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

// Public STUN + Open Relay TURN servers so WebRTC works across mobile CGNAT/Symmetric NAT
// (MTN, Airtel, Zamtel, school/office Wi-Fi). For guaranteed high-volume uptime, swap these
// credentials with a dedicated Metered or Cloudflare TURN account.
export const ICE_SERVERS: RTCConfiguration = {
  iceCandidatePoolSize: 2,
  iceTransportPolicy: 'all',
  iceServers: [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
    {urls: 'stun:stun.cloudflare.com:3478'},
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
  ],
};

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

export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 3500): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let hasSrflxOrRelay = false;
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
        // Relay candidate gathered — short grace to include backup relay then proceed immediately
        if (graceTimer !== null) window.clearTimeout(graceTimer);
        graceTimer = window.setTimeout(finish, 350);
      } else if (!hasSrflxOrRelay && candStr.includes(' typ srflx ')) {
        hasSrflxOrRelay = true;
        graceTimer = window.setTimeout(finish, 1800);
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}
