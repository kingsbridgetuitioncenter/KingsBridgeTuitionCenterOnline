import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from './firebase';

export type DrawTool = 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'text';
export type BoardTheme = 'whiteboard' | 'chalkboard' | 'grid';

export interface ClassroomRecordingState {
  isRecording: boolean;
  recordingByUid: string;
  recordingByName: string;
  recordingStartedAt: number;
  recordingStoppedAt: number;
}

export interface StrokePoint {
  x: number;
  y: number;
}

export interface ClassroomStroke {
  id: string;
  tool: DrawTool;
  color: string;
  width: number;
  points?: StrokePoint[];
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
  text?: string;
  authorId: string;
  authorName: string;
  createdAt: number;
}

export interface ClassroomMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  timestamp: number;
}

export interface ClassroomComment {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  text: string;
  timestamp: number;
}

export interface ClassroomParticipant {
  clientId: string;
  userId: string;
  name: string;
  role: string;
  color: string;
  handRaised: boolean;
  isTyping?: boolean;
  canSpeak?: boolean;
  forceMuted?: boolean;
  removed?: boolean;
  joinedAt: number;
}

export interface ClassroomBoardPage {
  title: string;
  pageNumber: number;
  totalPages: number;
  imageDataUrl: string;
  width: number;
  height: number;
  uploadedByUid: string;
  uploadedByName: string;
  updatedAt: number;
}

const MAX_POINTS = 160;
const MAX_POINTS_JSON_LEN = 15800;

export function sanitizeClassroomId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'kb-general';
}

function clampUnit(n: number | undefined): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, Math.round(n * 1000) / 1000));
}

function encodePoints(points?: StrokePoint[]): string {
  if (!points || points.length === 0) return '[]';
  const step = points.length > MAX_POINTS ? (points.length - 1) / (MAX_POINTS - 1) : 1;
  const sampled: Array<[number, number]> = [];
  if (step === 1) {
    for (const p of points) {
      sampled.push([clampUnit(p.x), clampUnit(p.y)]);
    }
  } else {
    for (let i = 0; i < MAX_POINTS; i += 1) {
      const p = points[Math.min(points.length - 1, Math.round(i * step))];
      sampled.push([clampUnit(p.x), clampUnit(p.y)]);
    }
  }
  const encoded = JSON.stringify(sampled);
  if (encoded.length <= MAX_POINTS_JSON_LEN) return encoded;
  return JSON.stringify(sampled.filter((_, idx) => idx % 2 === 0)).slice(0, MAX_POINTS_JSON_LEN);
}

function decodePoints(pointsJson: unknown): StrokePoint[] | undefined {
  if (typeof pointsJson !== 'string' || !pointsJson || pointsJson === '[]') return undefined;
  try {
    const parsed = JSON.parse(pointsJson) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed
      .filter((item): item is [number, number] => Array.isArray(item) && typeof item[0] === 'number' && typeof item[1] === 'number')
      .map(([x, y]) => ({x, y}));
  } catch {
    return undefined;
  }
}

function tsToMillis(raw: unknown): number {
  const ts = raw as Timestamp | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return Date.now();
}

export function subscribeToClassroom(
  rawRoomId: string,
  callbacks: {
    onTheme: (theme: BoardTheme) => void;
    onRecordingState?: (state: ClassroomRecordingState) => void;
    onStrokes: (strokes: ClassroomStroke[]) => void;
    onMessages: (messages: ClassroomMessage[]) => void;
    onParticipants: (participants: ClassroomParticipant[]) => void;
    onStatus: (synced: boolean) => void;
    onError: (message: string) => void;
  },
): Unsubscribe {
  const roomId = sanitizeClassroomId(rawRoomId);
  const roomRef = doc(db, 'classRooms', roomId);

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      roomRef,
      (snap) => {
        callbacks.onStatus(true);
        if (snap.exists()) {
          const data = snap.data();
          const theme = data.boardTheme;
          if (theme === 'whiteboard' || theme === 'chalkboard' || theme === 'grid') {
            callbacks.onTheme(theme);
          }
          callbacks.onRecordingState?.({
            isRecording: Boolean(data.isRecording),
            recordingByUid: typeof data.recordingByUid === 'string' ? data.recordingByUid : '',
            recordingByName: typeof data.recordingByName === 'string' ? data.recordingByName : '',
            recordingStartedAt:
              typeof data.recordingStartedAt === 'number' ? data.recordingStartedAt : 0,
            recordingStoppedAt:
              typeof data.recordingStoppedAt === 'number' ? data.recordingStoppedAt : 0,
          });
        } else {
          callbacks.onRecordingState?.({
            isRecording: false,
            recordingByUid: '',
            recordingByName: '',
            recordingStartedAt: 0,
            recordingStoppedAt: 0,
          });
        }
      },
      (err) => {
        callbacks.onStatus(false);
        callbacks.onError('Could not connect to live classroom room.');
        console.error('Room listener error:', err);
      },
    ),
  );

  const strokesQuery = query(
    collection(db, 'classRooms', roomId, 'strokes'),
    orderBy('createdAt', 'desc'),
    limit(120),
  );
  unsubs.push(
    onSnapshot(
      strokesQuery,
      (snap) => {
        callbacks.onStatus(true);
        const list: ClassroomStroke[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              tool: (data.tool as DrawTool) || 'pen',
              color: String(data.color || '#0F4C3A'),
              width: Number(data.width || 3),
              points: decodePoints(data.pointsJson),
              startX: typeof data.startX === 'number' ? data.startX : undefined,
              startY: typeof data.startY === 'number' ? data.startY : undefined,
              endX: typeof data.endX === 'number' ? data.endX : undefined,
              endY: typeof data.endY === 'number' ? data.endY : undefined,
              text: typeof data.text === 'string' && data.text ? data.text : undefined,
              authorId: String(data.authorId || ''),
              authorName: String(data.authorName || 'Member'),
              createdAt: tsToMillis(data.createdAt),
            };
          })
          .reverse();
        callbacks.onStrokes(list);
      },
      (err) => {
        callbacks.onStatus(false);
        callbacks.onError('Could not connect to live whiteboard strokes.');
        console.error('Strokes listener error:', err);
      },
    ),
  );

  const messagesQuery = query(
    collection(db, 'classRooms', roomId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      messagesQuery,
      (snap) => {
        callbacks.onStatus(true);
        const list: ClassroomMessage[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              senderId: String(data.senderId || ''),
              senderName: String(data.senderName || 'Member'),
              senderRole: String(data.senderRole || 'Learner'),
              text: String(data.text || ''),
              timestamp: tsToMillis(data.createdAt),
            };
          })
          .reverse();
        callbacks.onMessages(list);
      },
      (err) => {
        callbacks.onStatus(false);
        callbacks.onError('Could not load live chat messages. Check your internet or sign in again.');
        console.error('Messages listener error:', err);
      },
    ),
  );

  const participantsQuery = query(
    collection(db, 'classRooms', roomId, 'participants'),
    limit(60),
  );
  unsubs.push(
    onSnapshot(
      participantsQuery,
      (snap) => {
        const list: ClassroomParticipant[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            clientId: d.id,
            userId: String(data.uid || d.id),
            name: String(data.name || 'Member'),
            role: String(data.role || 'Learner'),
            color: String(data.color || '#0F4C3A'),
            handRaised: Boolean(data.handRaised),
            isTyping: Boolean(data.isTyping),
            canSpeak: Boolean(data.canSpeak),
            forceMuted: Boolean(data.forceMuted),
            removed: Boolean(data.removed),
            joinedAt: tsToMillis(data.updatedAt),
          };
        });
        callbacks.onParticipants(list);
      },
      (err) => {
        callbacks.onError('Could not load classroom participants.');
        console.error('Participants listener error:', err);
      },
    ),
  );

  return () => {
    for (const unsub of unsubs) unsub();
  };
}

export async function saveRoomTheme(rawRoomId: string, boardTheme: BoardTheme): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}`;
  try {
    await setDoc(
      doc(db, 'classRooms', roomId),
      {
        roomId,
        boardTheme,
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function setRoomRecordingState(
  rawRoomId: string,
  boardTheme: BoardTheme,
  state: ClassroomRecordingState,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}`;
  try {
    await setDoc(
      doc(db, 'classRooms', roomId),
      {
        roomId,
        boardTheme,
        isRecording: Boolean(state.isRecording),
        recordingByUid: state.recordingByUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
        recordingByName: (state.recordingByName || '').trim().slice(0, 80),
        recordingStartedAt: Math.max(0, Math.floor(state.recordingStartedAt || 0)),
        recordingStoppedAt: Math.max(0, Math.floor(state.recordingStoppedAt || 0)),
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveClassroomStroke(
  rawRoomId: string,
  stroke: ClassroomStroke,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const strokeId = stroke.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `s-${Date.now()}`;
  const path = `classRooms/${roomId}/strokes/${strokeId}`;
  try {
    await setDoc(doc(db, 'classRooms', roomId, 'strokes', strokeId), {
      tool: stroke.tool,
      color: stroke.color.slice(0, 24),
      width: Math.max(1, Math.min(40, Math.round(stroke.width))),
      pointsJson: encodePoints(stroke.points),
      startX: clampUnit(stroke.startX),
      startY: clampUnit(stroke.startY),
      endX: clampUnit(stroke.endX),
      endY: clampUnit(stroke.endY),
      text: (stroke.text || '').slice(0, 200),
      authorId: stroke.authorId,
      authorName: (stroke.authorName || 'Member').slice(0, 80),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteClassroomStroke(rawRoomId: string, strokeId: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const cleanId = strokeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (!cleanId) return;
  const path = `classRooms/${roomId}/strokes/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'strokes', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearClassroomStrokes(rawRoomId: string, strokeIds: string[]): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  if (strokeIds.length === 0) return;
  try {
    for (let i = 0; i < strokeIds.length; i += 350) {
      const batch = writeBatch(db);
      const chunk = strokeIds.slice(i, i + 350);
      for (const sid of chunk) {
        const cleanId = sid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
        if (cleanId) {
          batch.delete(doc(db, 'classRooms', roomId, 'strokes', cleanId));
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `classRooms/${roomId}/strokes`);
  }
}

export async function sendClassroomMessage(
  rawRoomId: string,
  msg: {id: string; senderId: string; senderName: string; senderRole: string; text: string},
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const msgId = msg.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `m-${Date.now()}`;
  const cleanText = msg.text.trim().slice(0, 600);
  if (!cleanText) return;
  const path = `classRooms/${roomId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'classRooms', roomId, 'messages', msgId), {
      senderId: msg.senderId,
      senderName: (msg.senderName || 'Member').slice(0, 80),
      senderRole: (msg.senderRole || 'Learner').slice(0, 40),
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function upsertClassroomParticipant(
  rawRoomId: string,
  participant: {
    uid: string;
    name: string;
    role: string;
    color: string;
    handRaised: boolean;
    isTyping?: boolean;
    canSpeak?: boolean;
  },
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}/participants/${participant.uid}`;
  try {
    await setDoc(
      doc(db, 'classRooms', roomId, 'participants', participant.uid),
      {
        uid: participant.uid,
        name: (participant.name || 'Member').slice(0, 80),
        role: (participant.role || 'Learner').slice(0, 40),
        color: participant.color.slice(0, 24),
        handRaised: Boolean(participant.handRaised),
        isTyping: Boolean(participant.isTyping),
        ...(participant.canSpeak !== undefined ? {canSpeak: Boolean(participant.canSpeak)} : {}),
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export const PARTICIPANT_STALE_MS = 420_000;

export function isParticipantActive(
  participant: {removed?: boolean; joinedAt: number},
  now: number = Date.now(),
): boolean {
  if (participant.removed) return false;
  if (!participant.joinedAt) return true;
  return now - participant.joinedAt <= PARTICIPANT_STALE_MS;
}

export async function touchClassroomParticipant(rawRoomId: string, uid: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await updateDoc(doc(db, 'classRooms', roomId, 'participants', uid), {
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: participant doc may already be removed or user may be offline
  }
}

export async function setClassroomTyping(
  rawRoomId: string,
  uid: string,
  isTyping: boolean,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await updateDoc(doc(db, 'classRooms', roomId, 'participants', uid), {
      isTyping: Boolean(isTyping),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: participant doc may not exist yet or client may be briefly offline
  }
}

export async function setParticipantCanSpeak(
  rawRoomId: string,
  targetUid: string,
  canSpeak: boolean,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}/participants/${targetUid}`;
  try {
    await updateDoc(doc(db, 'classRooms', roomId, 'participants', targetUid), {
      canSpeak: Boolean(canSpeak),
      forceMuted: !canSpeak,
      ...(canSpeak ? {handRaised: false} : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setParticipantForceMuted(
  rawRoomId: string,
  targetUid: string,
  forceMuted: boolean,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}/participants/${targetUid}`;
  try {
    await updateDoc(doc(db, 'classRooms', roomId, 'participants', targetUid), {
      forceMuted: Boolean(forceMuted),
      ...(forceMuted ? {canSpeak: false} : {}),
      updatedAt: serverTimestamp(),
    });
    if (forceMuted) {
      await updateDoc(doc(db, 'classRooms', roomId, 'videoPeers', targetUid), {
        micMuted: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeParticipantFromClass(
  rawRoomId: string,
  targetUid: string,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await updateDoc(doc(db, 'classRooms', roomId, 'participants', targetUid), {
      removed: true,
      canSpeak: false,
      forceMuted: true,
      handRaised: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Fallback if doc already removed
  }
  await deleteDoc(doc(db, 'classRooms', roomId, 'videoPeers', targetUid)).catch(() => {});
}

export async function removeClassroomParticipant(rawRoomId: string, uid: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'participants', uid));
  } catch {
    // Non-fatal cleanup on leave
  }
}

export function subscribeToClassroomComments(
  rawRoomId: string,
  onComments: (comments: ClassroomComment[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const roomId = sanitizeClassroomId(rawRoomId);
  const commentsQuery = query(
    collection(db, 'classRooms', roomId, 'comments'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    commentsQuery,
    (snap) => {
      const list: ClassroomComment[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorRole: String(data.authorRole || 'Learner'),
            text: String(data.text || ''),
            timestamp: tsToMillis(data.createdAt),
          };
        })
        .reverse();
      onComments(list);
    },
    (err) => {
      console.error('Comments listener error:', err);
      onError?.('Could not load classroom comments.');
    },
  );
}

export async function postClassroomComment(
  rawRoomId: string,
  comment: {id: string; authorId: string; authorName: string; authorRole: string; text: string},
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const commentId = comment.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `c-${Date.now()}`;
  const cleanText = comment.text.trim().slice(0, 800);
  if (!cleanText) return;
  const path = `classRooms/${roomId}/comments/${commentId}`;
  try {
    await setDoc(doc(db, 'classRooms', roomId, 'comments', commentId), {
      authorId: comment.authorId,
      authorName: (comment.authorName || 'Member').slice(0, 80),
      authorRole: (comment.authorRole || 'Learner').slice(0, 40),
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteClassroomComment(rawRoomId: string, commentId: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const cleanId = commentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (!cleanId) return;
  const path = `classRooms/${roomId}/comments/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'comments', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeToBoardPage(
  rawRoomId: string,
  onPage: (page: ClassroomBoardPage | null) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const roomId = sanitizeClassroomId(rawRoomId);
  const ref = doc(db, 'classRooms', roomId, 'boardPage', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onPage(null);
        return;
      }
      const data = snap.data();
      const imageDataUrl = typeof data.imageDataUrl === 'string' ? data.imageDataUrl : '';
      if (
        !imageDataUrl ||
        (!imageDataUrl.startsWith('data:image/jpeg;base64,') &&
          !imageDataUrl.startsWith('data:image/webp;base64,'))
      ) {
        onPage(null);
        return;
      }
      onPage({
        title: String(data.title || 'PDF Book'),
        pageNumber: Math.max(1, Number(data.pageNumber) || 1),
        totalPages: Math.max(1, Number(data.totalPages) || 1),
        imageDataUrl,
        width: Math.max(100, Math.min(4000, Math.round(Number(data.width) || 1200))),
        height: Math.max(100, Math.min(4000, Math.round(Number(data.height) || 1600))),
        uploadedByUid: String(data.uploadedByUid || ''),
        uploadedByName: String(data.uploadedByName || 'Tutor'),
        updatedAt: tsToMillis(data.updatedAt),
      });
    },
    (err) => {
      console.error('Board page listener error:', err);
      onError?.('Could not load the shared PDF page.');
    },
  );
}

export async function saveBoardPage(
  rawRoomId: string,
  page: Omit<ClassroomBoardPage, 'updatedAt'>,
): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}/boardPage/current`;
  const cleanTitle = (page.title || 'PDF Book').trim().slice(0, 140) || 'PDF Book';
  const totalPages = Math.max(1, Math.min(5000, Math.round(page.totalPages)));
  const pageNumber = Math.max(1, Math.min(totalPages, Math.round(page.pageNumber)));
  const width = Math.max(100, Math.min(4000, Math.round(page.width)));
  const height = Math.max(100, Math.min(4000, Math.round(page.height)));

  if (page.imageDataUrl.length < 24 || page.imageDataUrl.length > 450000) {
    throw new Error('This PDF page is too large to sync. Try zooming out or using a simpler PDF.');
  }
  if (
    !page.imageDataUrl.startsWith('data:image/jpeg;base64,') &&
    !page.imageDataUrl.startsWith('data:image/webp;base64,')
  ) {
    throw new Error('Unsupported PDF page format.');
  }

  try {
    await setDoc(doc(db, 'classRooms', roomId, 'boardPage', 'current'), {
      title: cleanTitle,
      pageNumber,
      totalPages,
      imageDataUrl: page.imageDataUrl,
      width,
      height,
      uploadedByUid: page.uploadedByUid,
      uploadedByName: (page.uploadedByName || 'Tutor').slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function clearBoardPage(rawRoomId: string): Promise<void> {
  const roomId = sanitizeClassroomId(rawRoomId);
  const path = `classRooms/${roomId}/boardPage/current`;
  try {
    await deleteDoc(doc(db, 'classRooms', roomId, 'boardPage', 'current'));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
