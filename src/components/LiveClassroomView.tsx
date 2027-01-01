import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Hand,
  Highlighter,
  LogOut,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Move,
  PenTool,
  Send,
  Square,
  Trash2,
  Type,
  Undo2,
  UserX,
  Users,
  Video,
  FileText,
  Check,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {VideoCallState} from './BuiltInVideoPanel';
import {SfuVideoPanel} from './SfuVideoPanel';
import {ThemeToggle} from './ThemeToggle';
import {useBackHandler} from '../lib/backStack';
import {
  isSfuConfigured,
  leaveSfuRoom,
  leaveSfuRoomBeacon,
  removeSfuParticipant,
  setSfuCameraPermission,
  setSfuSpeakingPermission,
} from '../lib/sfuService';
import type {ClassSession, ResourceItem} from '../types';
import {
  clearBoardPage,
  clearClassroomStrokes,
  deleteClassroomComment,
  deleteClassroomStroke,
  isParticipantActive,
  postClassroomComment,
  removeClassroomParticipant,
  removeParticipantFromClass,
  sanitizeClassroomId,
  saveBoardPage,
  saveClassroomStroke,
  saveRoomTheme,
  sendClassroomMessage,
  setClassroomTyping,
  setParticipantCanSpeak,
  setParticipantForceMuted,
  setRoomRecordingState,
  subscribeToBoardPage,
  subscribeToClassroom,
  subscribeToClassroomComments,
  touchClassroomParticipant,
  upsertClassroomParticipant,
  type BoardTheme,
  type ClassroomBoardPage,
  type ClassroomComment,
  type ClassroomMessage as ChatMessage,
  type ClassroomParticipant as Participant,
  type ClassroomRecordingState,
  type ClassroomStroke as WhiteboardStroke,
  type DrawTool,
  type StrokePoint,
} from '../lib/classroomService';
import {
  destroyPdfDocument,
  openPdfDocument,
  renderPdfPage,
  type LoadedPdfDocument,
} from '../lib/pdfBoardService';

const PARTICIPANT_COLORS = ['#0F4C3A', '#1D4ED8', '#9C7125', '#7C3AED', '#BE123C', '#0369A1'];

interface LiveClassroomViewProps {
  session: ClassSession;
  resources: ResourceItem[];
  userId: string;
  userName: string;
  userRole: string;
  onBack: () => void;
  onSignOut?: () => void;
  onLogAttendance?: () => Promise<void>;
  isAuthenticated: boolean;
  isStaff?: boolean;
  isAdmin?: boolean;
  onStartLiveClass?: () => Promise<void> | void;
  onEndLiveClass?: () => Promise<void> | void;
  onSignIn?: () => void;
  initialStageMode?: 'whiteboard' | 'video';
}

const COLORS = ['#13201B', '#0F4C3A', '#1D4ED8', '#B42318', '#9C7125', '#FFFFFF'];

function safeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function LiveClassroomView({
  session,
  resources,
  userId,
  userName,
  userRole,
  onBack,
  onSignOut,
  onLogAttendance,
  isAuthenticated,
  isStaff = false,
  isAdmin = false,
  onStartLiveClass,
  onEndLiveClass,
  onSignIn,
  initialStageMode = 'whiteboard',
}: LiveClassroomViewProps) {
  const sfuAvailable = isSfuConfigured();
  const [stageMode, setStageMode] = useState<'whiteboard' | 'video'>(initialStageMode);
  const [sideTab, setSideTab] = useState<'chat' | 'comments' | 'people' | 'resources'>('chat');
  const [linkCopied, setLinkCopied] = useState(false);
  const [videoCallState, setVideoCallState] = useState<VideoCallState>({
    inCall: false,
    watchOnly: false,
    micMuted: false,
    speakerMuted: false,
    hasLiveBroadcaster: false,
    connectedCount: 0,
    connectingCount: 0,
    failedCount: 0,
    usingRelay: false,
  });

  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState('#0F4C3A');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [boardTheme, setBoardTheme] = useState<BoardTheme>('whiteboard');
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [comments, setComments] = useState<ClassroomComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [moderationBusyUid, setModerationBusyUid] = useState<string | null>(null);
  const [moderationError, setModerationError] = useState('');
  const [connected, setConnected] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [attendanceSaved, setAttendanceSaved] = useState(false);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [textDraft, setTextDraft] = useState<{x: number; y: number; value: string} | null>(null);
  const [boardPage, setBoardPage] = useState<ClassroomBoardPage | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfZoom, setPdfZoom] = useState(1);
  const [pdfPageInput, setPdfPageInput] = useState('1');
  const [localPdfMeta, setLocalPdfMeta] = useState<{title: string; totalPages: number} | null>(null);
  const [boardInteraction, setBoardInteraction] = useState<'draw' | 'scroll'>('draw');
  const [boardFocused, setBoardFocused] = useState(false);
  const [tutorAlerts, setTutorAlerts] = useState<
    Array<{id: string; uid: string; name: string; kind: 'joined' | 'hand'; canSpeak: boolean; createdAt: number}>
  >([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardWrapRef = useRef<HTMLDivElement | null>(null);
  const pdfScrollRef = useRef<HTMLDivElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const localPdfDocRef = useRef<LoadedPdfDocument | null>(null);
  const isDrawingRef = useRef(false);
  const activeStrokeRef = useRef<WhiteboardStroke | null>(null);
  const activeTouchPointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());
  const lastTwoFingerCenterRef = useRef<{x: number; y: number} | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const commentsEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const isTypingSentRef = useRef<boolean>(false);
  const lastTouchSentRef = useRef<number>(0);
  const [typingTick, setTypingTick] = useState(0);
  const [presenceTick, setPresenceTick] = useState(0);
  const [recordingState, setRecordingState] = useState<ClassroomRecordingState>({
    isRecording: false,
    recordingByUid: '',
    recordingByName: '',
    recordingStartedAt: 0,
    recordingStoppedAt: 0,
  });
  const [recordingStoppedNotice, setRecordingStoppedNotice] = useState('');
  const [localRecordingActive, setLocalRecordingActive] = useState(false);

  const stageModeRef = useRef<'whiteboard' | 'video'>(initialStageMode);
  const boardThemeRef = useRef<BoardTheme>('whiteboard');
  const boardPageRef = useRef<ClassroomBoardPage | null>(null);
  const prevIsRecordingRef = useRef(false);
  const stopLocalRecordingRef = useRef<(() => Promise<void>) | null>(null);
  const removedByTutorRef = useRef(false);
  const handRaisedRef = useRef(false);
  const participantsInitializedRef = useRef(false);
  const seenParticipantUidsRef = useRef<Set<string>>(new Set());
  const prevHandsRaisedRef = useRef<Set<string>>(new Set());
  const isStaffRef = useRef(isStaff);
  const isAuthenticatedRef = useRef(isAuthenticated);
  const audioCtxRef = useRef<AudioContext | null>(null);
  isStaffRef.current = isStaff;
  isAuthenticatedRef.current = isAuthenticated;

  const playTutorChime = useCallback((kind: 'joined' | 'hand') => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const notes = kind === 'hand' ? [587.33, 880] : [523.25, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.0001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.07, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.26);
      });
    } catch {
      // Ignore if browser blocks audio before user interaction.
    }
  }, []);

  useEffect(() => {
    stageModeRef.current = stageMode;
  }, [stageMode]);

  useEffect(() => {
    boardThemeRef.current = boardTheme;
  }, [boardTheme]);

  useEffect(() => {
    boardPageRef.current = boardPage;
  }, [boardPage]);

  const canWriteBoard = !isAuthenticated || isStaff;
  const canModerateBoard = canWriteBoard;

  const roomId = sanitizeClassroomId(session.roomId || 'kb-general');
  const myColor = PARTICIPANT_COLORS[userId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PARTICIPANT_COLORS.length];
  const sessionResources = resources.filter(
    (r) => r.courseTitle.toLowerCase() === session.courseTitle.toLowerCase() || resources.length <= 4,
  );

  // Real-time Firestore classroom sync (works on Netlify, GitHub Pages, and AI Studio)
  useEffect(() => {
    setSyncError('');
    if (!isAuthenticated) {
      setConnected(false);
      setMessages([
        {
          id: `welcome-${roomId}`,
          senderId: 'system',
          senderName: 'KingsBridge Classroom',
          senderRole: 'Host',
          text: 'Preview mode — you can draw locally here or open Live Video. Sign in through the portal to sync the whiteboard and chat live with your tutor and classmates.',
          timestamp: Date.now(),
        },
      ]);
      setParticipants([
        {
          clientId: userId,
          userId,
          name: userName,
          role: userRole,
          color: myColor,
          handRaised: false,
          joinedAt: Date.now(),
        },
      ]);
      return;
    }

    const unsub = subscribeToClassroom(roomId, {
      onTheme: (theme) => setBoardTheme(theme),
      onRecordingState: (next) => {
        setRecordingState(next);
        if (next.isRecording) {
          setRecordingStoppedNotice('');
        } else if (prevIsRecordingRef.current && !next.isRecording) {
          const who = next.recordingByName ? ` (${next.recordingByName})` : '';
          setRecordingStoppedNotice(`Recording stopped${who}.`);
        }
        prevIsRecordingRef.current = next.isRecording;
      },
      onStrokes: (list) => setStrokes(list),
      onMessages: (list) => {
        if (list.length === 0) {
          setMessages([
            {
              id: `welcome-${roomId}`,
              senderId: 'system',
              senderName: 'KingsBridge Classroom',
              senderRole: 'Host',
              text: 'Live room ready. Draw on the shared whiteboard, switch to Live Video for screen sharing, or ask a question here.',
              timestamp: Date.now(),
            },
          ]);
        } else {
          setMessages(list);
        }
      },
      onParticipants: (list) => {
        setParticipants(list);
        const me = list.find((p) => p.userId === userId);
        if (me) setHandRaised(me.handRaised);

        const nextSeen = seenParticipantUidsRef.current;
        const prevHands = prevHandsRaisedRef.current;
        const currentHands = new Set<string>();
        const newAlerts: Array<{
          id: string;
          uid: string;
          name: string;
          kind: 'joined' | 'hand';
          canSpeak: boolean;
          createdAt: number;
        }> = [];
        const now = Date.now();

        for (const p of list) {
          if (p.handRaised) currentHands.add(p.userId);
          if (!participantsInitializedRef.current) {
            nextSeen.add(p.userId);
            continue;
          }
          if (!isStaffRef.current || !isAuthenticatedRef.current) {
            nextSeen.add(p.userId);
            continue;
          }
          if (p.userId === userId || isStaffRoleLabel(p.role)) {
            nextSeen.add(p.userId);
            continue;
          }
          const canSpeakNow = Boolean(p.canSpeak && !p.forceMuted);
          if (!nextSeen.has(p.userId)) {
            nextSeen.add(p.userId);
            newAlerts.push({
              id: `join-${p.userId}-${now}`,
              uid: p.userId,
              name: p.name || 'Student',
              kind: 'joined',
              canSpeak: canSpeakNow,
              createdAt: now,
            });
          } else if (p.handRaised && !prevHands.has(p.userId)) {
            newAlerts.push({
              id: `hand-${p.userId}-${now}`,
              uid: p.userId,
              name: p.name || 'Student',
              kind: 'hand',
              canSpeak: canSpeakNow,
              createdAt: now,
            });
          }
        }

        participantsInitializedRef.current = true;
        prevHandsRaisedRef.current = currentHands;

        if (newAlerts.length > 0) {
          const chimeKind = newAlerts.some((a) => a.kind === 'hand') ? 'hand' : 'joined';
          playTutorChime(chimeKind);
          setTutorAlerts((prev) => {
            const byUid = new Set(newAlerts.map((a) => a.uid));
            const kept = prev.filter((a) => !byUid.has(a.uid));
            return [...newAlerts, ...kept].slice(0, 3);
          });
        } else if (isStaffRef.current) {
          // Keep existing alert states synced (e.g. remove hand alert when lowered or update canSpeak).
          setTutorAlerts((prev) => {
            if (prev.length === 0) return prev;
            const byUser = new Map(list.map((p) => [p.userId, p]));
            return prev
              .filter((a) => {
                const peer = byUser.get(a.uid);
                if (!peer) return false;
                if (a.kind === 'hand' && !peer.handRaised) return false;
                return true;
              })
              .map((a) => {
                const peer = byUser.get(a.uid);
                return peer ? {...a, canSpeak: Boolean(peer.canSpeak && !peer.forceMuted)} : a;
              });
          });
        }
      },
      onStatus: (synced) => setConnected(synced),
      onError: (message) => setSyncError(message),
    });

    void upsertClassroomParticipant(roomId, {
      uid: userId,
      name: userName,
      role: userRole,
      color: myColor,
      handRaised: false,
      ...(isStaff ? {canSpeak: true} : {}),
    }).catch((err) => console.error('Could not join roster:', err));

    const unsubComments = subscribeToClassroomComments(
      roomId,
      (list) => {
        setComments(list);
        setCommentError('');
      },
      (message) => setCommentError(message),
    );

    const unsubBoardPage = subscribeToBoardPage(
      roomId,
      (page) => {
        setBoardPage(page);
        if (page) setPdfPageInput(String(page.pageNumber));
      },
      (message) => setPdfError(message),
    );

    lastTouchSentRef.current = Date.now();
    const maybeTouchPresence = () => {
      if (document.visibilityState !== 'visible' || removedByTutorRef.current) return;
      const now = Date.now();
      if (now - lastTouchSentRef.current < 120_000) return;
      lastTouchSentRef.current = now;
      void touchClassroomParticipant(roomId, userId);
    };

    const heartbeatId = window.setInterval(() => {
      maybeTouchPresence();
    }, 300_000);

    const presenceRefreshId = window.setInterval(() => {
      setPresenceTick((t) => t + 1);
    }, 60_000);

    const handleVisibilityChange = () => {
      maybeTouchPresence();
    };

    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      if (sfuAvailable) {
        leaveSfuRoomBeacon(roomId);
      }
      if (!removedByTutorRef.current) {
        void removeClassroomParticipant(roomId, userId);
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !removedByTutorRef.current) {
        void upsertClassroomParticipant(roomId, {
          uid: userId,
          name: userName,
          role: userRole,
          color: myColor,
          handRaised: handRaisedRef.current,
          ...(isStaff ? {canSpeak: true} : {}),
        }).catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.clearInterval(heartbeatId);
      window.clearInterval(presenceRefreshId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      isTypingSentRef.current = false;
      unsub();
      unsubComments();
      unsubBoardPage();
      if (!removedByTutorRef.current) {
        void removeClassroomParticipant(roomId, userId);
      }
    };
  }, [isAuthenticated, isStaff, roomId, sfuAvailable, userId, userName, userRole, myColor]);

  useEffect(() => {
    return () => {
      void destroyPdfDocument(localPdfDocRef.current);
      localPdfDocRef.current = null;
    };
  }, []);

  const anyOtherTyping = participants.some((p) => p.userId !== userId && p.isTyping);
  useEffect(() => {
    if (!anyOtherTyping) return;
    const id = window.setInterval(() => setTypingTick((t) => t + 1), 3000);
    return () => window.clearInterval(id);
  }, [anyOtherTyping]);

  useEffect(() => {
    if (sideTab === 'chat') {
      chatEndRef.current?.scrollIntoView({behavior: 'smooth'});
    } else if (sideTab === 'comments') {
      commentsEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [messages.length, comments.length, sideTab]);

  const drawStrokeOnCtx = useCallback(
    (ctx: CanvasRenderingContext2D, s: WhiteboardStroke, w: number, h: number) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (s.tool === 'eraser') {
        if (boardPage) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          ctx.strokeStyle = boardTheme === 'chalkboard' ? '#192A24' : '#FFFFFF';
        }
        ctx.lineWidth = s.width * 4;
      } else if (s.tool === 'highlighter') {
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = s.width * 5;
      } else {
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = s.width;
      }

      if ((s.tool === 'pen' || s.tool === 'highlighter' || s.tool === 'eraser') && s.points && s.points.length > 0) {
        if (s.points.length === 1) {
          const px = s.points[0].x * w;
          const py = s.points[0].y * h;
          const radius =
            s.tool === 'eraser'
              ? (s.width * 4) / 2
              : s.tool === 'highlighter'
                ? (s.width * 5) / 2
                : Math.max(1.5, s.width / 2);
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle =
            s.tool === 'eraser'
              ? boardPage
                ? 'rgba(0,0,0,1)'
                : boardTheme === 'chalkboard'
                  ? '#192A24'
                  : '#FFFFFF'
              : s.color;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(s.points[0].x * w, s.points[0].y * h);
          for (let i = 1; i < s.points.length; i += 1) {
            ctx.lineTo(s.points[i].x * w, s.points[i].y * h);
          }
          ctx.stroke();
        }
      } else if (s.tool === 'line' && s.startX !== undefined && s.startY !== undefined && s.endX !== undefined && s.endY !== undefined) {
        ctx.beginPath();
        ctx.moveTo(s.startX * w, s.startY * h);
        ctx.lineTo(s.endX * w, s.endY * h);
        ctx.stroke();
      } else if (s.tool === 'rect' && s.startX !== undefined && s.startY !== undefined && s.endX !== undefined && s.endY !== undefined) {
        ctx.strokeRect(s.startX * w, s.startY * h, (s.endX - s.startX) * w, (s.endY - s.startY) * h);
      } else if (s.tool === 'circle' && s.startX !== undefined && s.startY !== undefined && s.endX !== undefined && s.endY !== undefined) {
        const cx = ((s.startX + s.endX) / 2) * w;
        const cy = ((s.startY + s.endY) / 2) * h;
        const rx = Math.abs(s.endX - s.startX) * w * 0.5;
        const ry = Math.abs(s.endY - s.startY) * h * 0.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.tool === 'text' && s.text && s.startX !== undefined && s.startY !== undefined) {
        ctx.font = `${Math.max(14, s.width * 5)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(s.text, s.startX * w, s.startY * h);
      }
      ctx.restore();
    },
    [boardTheme, boardPage],
  );

  const renderCanvas = useCallback(
    (previewStroke?: WhiteboardStroke | null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      if (!boardPage) {
        ctx.fillStyle = boardTheme === 'chalkboard' ? '#192A24' : '#FFFFFF';
        ctx.fillRect(0, 0, w, h);

        if (boardTheme === 'grid') {
          ctx.strokeStyle = '#E8EBE6';
          ctx.lineWidth = 1;
          const step = 28;
          ctx.beginPath();
          for (let x = step; x < w; x += step) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
          }
          for (let y = step; y < h; y += step) {
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
          }
          ctx.stroke();
        }
      }

      for (const s of strokes) {
        drawStrokeOnCtx(ctx, s, w, h);
      }
      if (previewStroke) {
        drawStrokeOnCtx(ctx, previewStroke, w, h);
      }
      ctx.restore();
    },
    [strokes, boardTheme, boardPage, drawStrokeOnCtx],
  );

  useEffect(() => {
    if (stageMode !== 'whiteboard') return;
    renderCanvas();
    const onResize = () => renderCanvas();
    window.addEventListener('resize', onResize);
    const canvasEl = canvasRef.current;
    let observer: ResizeObserver | null = null;
    if (canvasEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => renderCanvas());
      observer.observe(canvasEl);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [renderCanvas, stageMode, boardPage, pdfZoom, boardFocused]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setBoardFocused(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && boardFocused && !document.fullscreenElement) {
        setBoardFocused(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [boardFocused]);

  useEffect(() => {
    if (stageMode !== 'whiteboard' && boardFocused) {
      setBoardFocused(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
  }, [stageMode, boardFocused]);

  useBackHandler(boardFocused, () => {
    setBoardFocused(false);
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => {});
    }
  });

  useEffect(() => {
    participantsInitializedRef.current = false;
    seenParticipantUidsRef.current.clear();
    prevHandsRaisedRef.current.clear();
    setTutorAlerts([]);
  }, [roomId]);

  useEffect(() => {
    if (tutorAlerts.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setTutorAlerts((prev) =>
        prev.filter((a) => now - a.createdAt < (a.kind === 'hand' ? 20_000 : 12_000)),
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [tutorAlerts.length]);

  useEffect(() => {
    return () => {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctx) void ctx.close().catch(() => {});
    };
  }, []);

  const toggleBoardFocus = () => {
    if (!boardFocused) {
      setBoardFocused(true);
      const el = whiteboardWrapRef.current;
      if (el && typeof el.requestFullscreen === 'function') {
        void el.requestFullscreen().catch(() => {
          // Graceful fallback: full-viewport CSS expansion stays active (e.g. iOS Safari / iframes).
        });
      }
    } else {
      setBoardFocused(false);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    }
  };

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const emitStroke = (stroke: WhiteboardStroke) => {
    setStrokes((prev) => [...prev, stroke]);
    if (isAuthenticated) {
      void saveClassroomStroke(roomId, stroke).catch((err) => {
        console.error('Could not sync stroke:', err);
      });
    }
  };

  const getTwoFingerCenter = () => {
    const pts = Array.from(activeTouchPointersRef.current.values());
    if (pts.length < 2) return null;
    return {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canWriteBoard || boardInteraction !== 'draw') return;

    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (activeTouchPointersRef.current.size >= 2) {
        // Cancel any stray single-finger stroke when the user places a second finger to scroll
        isDrawingRef.current = false;
        activeStrokeRef.current = null;
        renderCanvas();
        lastTwoFingerCenterRef.current = getTwoFingerCenter();
        return;
      }
    }

    const pt = getNormalizedPoint(e);

    if (tool === 'text') {
      setTextDraft({x: pt.x, y: pt.y, value: ''});
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on browsers/WebViews that restrict capture for touch
    }
    isDrawingRef.current = true;
    activeStrokeRef.current = {
      id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool,
      color,
      width: strokeWidth,
      points: tool === 'pen' || tool === 'highlighter' || tool === 'eraser' ? [pt] : undefined,
      startX: pt.x,
      startY: pt.y,
      endX: pt.x,
      endY: pt.y,
      authorId: userId,
      authorName: userName,
      createdAt: Date.now(),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canWriteBoard || boardInteraction !== 'draw') return;

    if (e.pointerType === 'touch' && activeTouchPointersRef.current.has(e.pointerId)) {
      activeTouchPointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (activeTouchPointersRef.current.size >= 2) {
        const nextCenter = getTwoFingerCenter();
        const prevCenter = lastTwoFingerCenterRef.current;
        if (nextCenter && prevCenter) {
          const dx = prevCenter.x - nextCenter.x;
          const dy = prevCenter.y - nextCenter.y;
          const scroller = pdfScrollRef.current;
          if (scroller) {
            const beforeTop = scroller.scrollTop;
            scroller.scrollLeft += dx;
            scroller.scrollTop += dy;
            const consumedY = scroller.scrollTop - beforeTop;
            const remainingY = dy - consumedY;
            if (Math.abs(remainingY) > 0.5) {
              window.scrollBy(0, remainingY);
            }
          } else if (Math.abs(dy) > 0.5) {
            window.scrollBy(0, dy);
          }
        }
        lastTwoFingerCenterRef.current = nextCenter;
        return;
      }
    }

    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getNormalizedPoint(e);
    const s = activeStrokeRef.current;
    if (s.points) {
      s.points.push(pt);
    } else {
      s.endX = pt.x;
      s.endY = pt.y;
    }
    renderCanvas(s);
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e?.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2) {
        lastTwoFingerCenterRef.current = null;
      }
    }
    if (!canWriteBoard || !isDrawingRef.current || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    isDrawingRef.current = false;
    activeStrokeRef.current = null;
    emitStroke(finished);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2) {
        lastTwoFingerCenterRef.current = null;
      }
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      activeStrokeRef.current = null;
      renderCanvas();
    }
  };

  const handleUndo = () => {
    if (!canWriteBoard) return;
    const ownedLast = [...strokes].reverse().find((s) => s.authorId === userId);
    const last = canModerateBoard ? ownedLast || strokes[strokes.length - 1] : ownedLast;
    if (!last) return;
    setStrokes((prev) => prev.filter((s) => s.id !== last.id));
    if (isAuthenticated) {
      void deleteClassroomStroke(roomId, last.id).catch((err) => {
        console.error('Could not undo stroke:', err);
      });
    }
  };

  const handleClearBoard = () => {
    if (!canWriteBoard) return;
    const targets = canModerateBoard ? strokes : strokes.filter((s) => s.authorId === userId);
    const ids = targets.map((s) => s.id);
    if (canModerateBoard) {
      setStrokes([]);
    } else {
      setStrokes((prev) => prev.filter((s) => s.authorId !== userId));
    }
    if (isAuthenticated && ids.length > 0) {
      void clearClassroomStrokes(roomId, ids).catch((err) => {
        console.error('Could not clear board:', err);
      });
    }
  };

  const handleThemeChange = (nextTheme: BoardTheme) => {
    if (!canWriteBoard) return;
    setBoardTheme(nextTheme);
    if (nextTheme === 'chalkboard' && color === '#13201B') setColor('#FFFFFF');
    if (nextTheme !== 'chalkboard' && color === '#FFFFFF') setColor('#0F4C3A');
    if (isAuthenticated) {
      void saveRoomTheme(roomId, nextTheme).catch((err) => {
        console.error('Could not update theme:', err);
      });
    }
  };

  const publishRenderedPage = async (doc: LoadedPdfDocument, title: string, pageNum: number) => {
    const rendered = await renderPdfPage(doc, pageNum);
    const nextPage: ClassroomBoardPage = {
      title,
      pageNumber: rendered.pageNumber,
      totalPages: rendered.totalPages,
      imageDataUrl: rendered.imageDataUrl,
      width: rendered.width,
      height: rendered.height,
      uploadedByUid: userId,
      uploadedByName: userName,
      updatedAt: Date.now(),
    };
    setBoardPage(nextPage);
    setPdfPageInput(String(rendered.pageNumber));
    if (isAuthenticated) {
      await saveBoardPage(roomId, {
        title: nextPage.title,
        pageNumber: nextPage.pageNumber,
        totalPages: nextPage.totalPages,
        imageDataUrl: nextPage.imageDataUrl,
        width: nextPage.width,
        height: nextPage.height,
        uploadedByUid: nextPage.uploadedByUid,
        uploadedByName: nextPage.uploadedByName,
      });
    }
  };

  const handleOpenPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canWriteBoard) return;
    setPdfError('');
    setPdfBusy(true);
    try {
      const opened = await openPdfDocument(file);
      await destroyPdfDocument(localPdfDocRef.current);
      localPdfDocRef.current = opened.doc;
      setLocalPdfMeta({title: opened.title, totalPages: opened.totalPages});
      setPdfZoom(1);
      await publishRenderedPage(opened.doc, opened.title, 1);
      requestAnimationFrame(() => {
        pdfScrollRef.current?.scrollTo({top: 0, left: 0});
        pdfScrollRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
      });
    } catch (err) {
      console.error('Could not open PDF book:', err);
      const rawMsg = err instanceof Error ? err.message : '';
      const isPassword = rawMsg.toLowerCase().includes('password');
      setPdfError(
        isPassword
          ? 'This PDF is password-protected. Please remove the password and try again.'
          : rawMsg || 'Could not open this PDF file. Please try another PDF.',
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const handleChangePdfPage = async (targetPage: number) => {
    if (!canWriteBoard || !localPdfDocRef.current || !localPdfMeta || pdfBusy) return;
    const clamped = Math.max(1, Math.min(localPdfMeta.totalPages, Math.round(targetPage)));
    setPdfError('');
    setPdfBusy(true);
    try {
      await publishRenderedPage(localPdfDocRef.current, localPdfMeta.title, clamped);
      requestAnimationFrame(() => {
        pdfScrollRef.current?.scrollTo({top: 0, left: 0});
      });
    } catch (err) {
      console.error('Could not change PDF page:', err);
      setPdfError(err instanceof Error ? err.message : 'Could not load that page.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleClosePdfBook = async () => {
    if (!canWriteBoard || pdfBusy) return;
    setPdfError('');
    setPdfBusy(true);
    try {
      await destroyPdfDocument(localPdfDocRef.current);
      localPdfDocRef.current = null;
      setLocalPdfMeta(null);
      setBoardPage(null);
      setPdfZoom(1);
      setPdfPageInput('1');
      if (isAuthenticated) {
        await clearBoardPage(roomId);
      }
    } catch (err) {
      console.error('Could not close PDF book:', err);
      setPdfError('Could not close the shared PDF page. Please try again.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const downloadDataUrl = (url: string) => {
      const link = document.createElement('a');
      link.download = `kingsbridge-${roomId}-${boardPage ? `page-${boardPage.pageNumber}` : 'board'}.png`;
      link.href = url;
      link.click();
    };
    if (!boardPage) {
      downloadDataUrl(canvas.toDataURL('image/png'));
      return;
    }
    const img = new Image();
    img.onload = () => {
      const merged = document.createElement('canvas');
      merged.width = canvas.width;
      merged.height = canvas.height;
      const ctx = merged.getContext('2d');
      if (!ctx) {
        downloadDataUrl(canvas.toDataURL('image/png'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, merged.width, merged.height);
      ctx.drawImage(img, 0, 0, merged.width, merged.height);
      ctx.drawImage(canvas, 0, 0, merged.width, merged.height);
      downloadDataUrl(merged.toDataURL('image/png'));
    };
    img.onerror = () => downloadDataUrl(canvas.toDataURL('image/png'));
    img.src = boardPage.imageDataUrl;
  };

  const handleChatInputChange = (nextVal: string) => {
    setChatInput(nextVal);
    // Typing status is kept local to avoid N×N Firestore participant broadcasts during live classes.
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatSending) return;
    setChatError('');
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (isAuthenticated && isTypingSentRef.current) {
      isTypingSentRef.current = false;
      void setClassroomTyping(roomId, userId, false);
    }
    const id = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!isAuthenticated) {
      setMessages((prev) => [
        ...prev,
        {id, senderId: userId, senderName: userName, senderRole: userRole, text: trimmed, timestamp: Date.now()},
      ]);
      setChatInput('');
      return;
    }

    setChatSending(true);
    setChatInput('');
    const optimistic: ChatMessage = {
      id,
      senderId: userId,
      senderName: userName,
      senderRole: userRole,
      text: trimmed,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev.filter((m) => m.id !== `welcome-${roomId}`), optimistic]);

    try {
      await sendClassroomMessage(roomId, {
        id,
        senderId: userId,
        senderName: userName,
        senderRole: userRole,
        text: trimmed,
      });
    } catch (err) {
      console.error('Could not send message:', err);
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setChatInput(trimmed);
      setChatError('Message could not be sent to the room. Check your internet connection and tap Send again.');
    } finally {
      setChatSending(false);
    }
  };

  const handleToggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    if (isAuthenticated) {
      void upsertClassroomParticipant(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        color: myColor,
        handRaised: next,
        isTyping: isTypingSentRef.current,
      }).catch((err) => console.error('Could not toggle hand:', err));
    }
  };

  const meParticipant = participants.find((p) => p.userId === userId);
  const canSpeakByTutor = isStaff || Boolean(meParticipant?.canSpeak);
  const forceMutedByTutor = !isStaff && Boolean(meParticipant?.forceMuted);
  const removedByTutor = !isStaff && Boolean(meParticipant?.removed);

  useEffect(() => {
    removedByTutorRef.current = removedByTutor;
  }, [removedByTutor]);

  useEffect(() => {
    handRaisedRef.current = handRaised;
  }, [handRaised]);

  const presenceNow = presenceTick >= 0 ? Date.now() : Date.now();
  const activeParticipants = participants.filter(
    (p) =>
      !p.removed &&
      (p.userId === userId || !isAuthenticated || isParticipantActive(p, presenceNow)),
  );

  const handleLeaveClassBack = () => {
    if (isAuthenticated && !removedByTutorRef.current) {
      if (sfuAvailable) {
        leaveSfuRoomBeacon(roomId);
      }
      void removeClassroomParticipant(roomId, userId);
    }
    onBack();
  };

  const handleLeaveAndSignOut = async () => {
    if (!onSignOut) return;
    if (isAuthenticated) {
      await Promise.allSettled([
        sfuAvailable ? leaveSfuRoom(roomId) : Promise.resolve(),
        !removedByTutorRef.current ? removeClassroomParticipant(roomId, userId) : Promise.resolve(),
      ]);
    }
    onSignOut();
  };

  const isStaffRoleLabel = (role: string) => {
    const lower = (role || '').toLowerCase();
    return (
      lower.includes('director') ||
      lower.includes('admin') ||
      lower.includes('tutor') ||
      lower.includes('developer') ||
      lower.includes('head of') ||
      lower.includes('teacher')
    );
  };

  const handleAllowSpeak = async (targetUid: string, allow: boolean): Promise<void> => {
    if (!isStaff || !isAuthenticated || !targetUid) return;
    setModerationBusyUid(targetUid);
    setModerationError('');
    try {
      const tasks: Promise<unknown>[] = [setParticipantCanSpeak(roomId, targetUid, allow)];
      if (sfuAvailable) {
        tasks.push(setSfuSpeakingPermission(roomId, targetUid, allow));
      }
      await Promise.all(tasks);
    } catch (err) {
      console.error('Could not update speaking permission:', err);
      setModerationError(
        err instanceof Error ? err.message : 'Could not update speaking permission. Please try again.',
      );
      throw err;
    } finally {
      setModerationBusyUid(null);
    }
  };

  const handleAllowCamera = async (targetUid: string, allowCamera: boolean): Promise<void> => {
    if (!isStaff || !isAuthenticated || !targetUid || !sfuAvailable) return;
    setModerationBusyUid(targetUid);
    setModerationError('');
    try {
      await setSfuCameraPermission(roomId, targetUid, allowCamera);
    } catch (err) {
      console.error('Could not update camera permission:', err);
      setModerationError(
        err instanceof Error ? err.message : 'Could not update camera permission.',
      );
      throw err;
    } finally {
      setModerationBusyUid(null);
    }
  };

  const handleMuteParticipant = async (targetUid: string): Promise<void> => {
    if (!isStaff || !isAuthenticated || !targetUid) return;
    setModerationBusyUid(targetUid);
    setModerationError('');
    try {
      const tasks: Promise<unknown>[] = [setParticipantForceMuted(roomId, targetUid, true)];
      if (sfuAvailable) {
        tasks.push(setSfuSpeakingPermission(roomId, targetUid, false));
      }
      await Promise.all(tasks);
    } catch (err) {
      console.error('Could not mute participant:', err);
      setModerationError(
        err instanceof Error ? err.message : 'Could not mute participant. Please try again.',
      );
      throw err;
    } finally {
      setModerationBusyUid(null);
    }
  };

  const handleRemoveParticipant = async (targetUid: string): Promise<void> => {
    if (!isStaff || !isAuthenticated || !targetUid) return;
    setModerationBusyUid(targetUid);
    setModerationError('');
    try {
      const tasks: Promise<unknown>[] = [removeParticipantFromClass(roomId, targetUid)];
      if (sfuAvailable) {
        tasks.push(removeSfuParticipant(roomId, targetUid));
      }
      await Promise.all(tasks);
    } catch (err) {
      console.error('Could not remove participant:', err);
      setModerationError(
        err instanceof Error ? err.message : 'Could not remove participant. Please try again.',
      );
      throw err;
    } finally {
      setModerationBusyUid(null);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentInput.trim();
    if (!trimmed || commentSending || !isAuthenticated) return;
    setCommentError('');
    setCommentSending(true);
    const id = `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic: ClassroomComment = {
      id,
      authorId: userId,
      authorName: userName,
      authorRole: userRole,
      text: trimmed.slice(0, 800),
      timestamp: Date.now(),
    };
    setComments((prev) => [...prev, optimistic]);
    setCommentInput('');
    try {
      await postClassroomComment(roomId, {
        id,
        authorId: userId,
        authorName: userName,
        authorRole: userRole,
        text: trimmed,
      });
    } catch (err) {
      console.error('Could not post comment:', err);
      setComments((prev) => prev.filter((c) => c.id !== id));
      setCommentInput(trimmed);
      setCommentError('Comment could not be posted. Check your connection and try again.');
    } finally {
      setCommentSending(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!isAuthenticated) return;
    setCommentError('');
    try {
      await deleteClassroomComment(roomId, commentId);
    } catch (err) {
      console.error('Could not delete comment:', err);
      setCommentError('Could not remove comment. Please try again.');
    }
  };

  const nowForTyping = typingTick >= 0 ? Date.now() : Date.now();
  const activeTypers = participants.filter(
    (p) => p.userId !== userId && p.isTyping && nowForTyping - p.joinedAt < 12000,
  );
  const typingLabel =
    activeTypers.length === 0
      ? ''
      : activeTypers.length === 1
        ? `${activeTypers[0].name} is typing...`
        : activeTypers.length === 2
          ? `${activeTypers[0].name} and ${activeTypers[1].name} are typing...`
          : `${activeTypers.length} people are typing...`;

  const handleMarkAttendance = async () => {
    if (!onLogAttendance || attendanceBusy || attendanceSaved) return;
    setAttendanceBusy(true);
    try {
      await onLogAttendance();
      setAttendanceSaved(true);
    } finally {
      setAttendanceBusy(false);
    }
  };

  const externalMeetingUrl = safeHttpUrl(session.meetingUrl || '');
  const activeVideoUrl = externalMeetingUrl;

  const handleCopyVideoLink = async () => {
    if (!activeVideoUrl) return;
    try {
      await navigator.clipboard.writeText(activeVideoUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2400);
    } catch {
      // Clipboard unavailable
    }
  };

  const tutorAlertsNode =
    isStaff && isAuthenticated && tutorAlerts.length > 0 ? (
      <div
        aria-live="polite"
        className="fixed top-16 right-4 z-[60] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        {tutorAlerts.map((alert) => (
          <div
            key={alert.id}
            className={`pointer-events-auto rounded-lg shadow-lg border p-3 flex items-start justify-between gap-3 ${
              alert.kind === 'hand'
                ? 'bg-kb-brass-soft border-[#9C7125]/50 text-kb-ink'
                : 'bg-kb-surface border-kb-border text-kb-ink'
            }`}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold flex items-center gap-1.5">
                {alert.kind === 'hand' ? (
                  <Hand className="w-3.5 h-3.5 text-kb-brass-text shrink-0" />
                ) : (
                  <Users className="w-3.5 h-3.5 text-kb-emerald-text shrink-0" />
                )}
                <span className="truncate">
                  {alert.name} {alert.kind === 'hand' ? 'raised their hand' : 'joined the class'}
                </span>
              </p>
              <p className="text-[11px] text-kb-muted">
                {alert.canSpeak ? 'Mic is already allowed.' : 'Mic is currently muted.'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {!alert.canSpeak && (
                  <button
                    type="button"
                    disabled={moderationBusyUid === alert.uid}
                    onClick={() => {
                      void handleAllowSpeak(alert.uid, true)
                        .then(() => {
                          setTutorAlerts((prev) => prev.filter((a) => a.id !== alert.id));
                        })
                        .catch(() => {});
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="w-3 h-3" />
                    Allow Speak
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (boardFocused) {
                      setBoardFocused(false);
                      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
                        void document.exitFullscreen().catch(() => {});
                      }
                    }
                    setSideTab('people');
                    setTutorAlerts((prev) => prev.filter((a) => a.id !== alert.id));
                  }}
                  className="px-2 py-1 text-[11px] font-medium border border-kb-border bg-kb-surface text-kb-ink rounded hover:bg-kb-subtle cursor-pointer"
                >
                  Open People
                </button>
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss alert"
              onClick={() => setTutorAlerts((prev) => prev.filter((a) => a.id !== alert.id))}
              className="p-0.5 text-kb-muted hover:text-kb-ink rounded cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    ) : null;

  return (
    <div className="min-h-screen bg-kb-canvas flex flex-col overflow-x-clip">
      {/* Classroom Header */}
      <header className="sticky top-0 z-30 min-h-14 bg-kb-surface border-b border-kb-border px-3 sm:px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleLeaveClassBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-kb-ink bg-kb-canvas border border-kb-border-strong rounded-md hover:bg-kb-emerald-soft hover:border-kb-emerald-border hover:text-kb-emerald-text transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back</span>
          </button>
          <span className="text-[#E2E5DE] hidden sm:inline" aria-hidden="true">|</span>
          <div className="min-w-0">
            <h1 className="font-serif text-sm sm:text-base font-semibold text-kb-ink truncate">
              {session.courseTitle}
            </h1>
            <p className="text-[11px] text-kb-muted truncate">
              {session.subject} · {session.tutorName} ·{' '}
              {session.status !== 'Live' && session.dateLabel === 'Live Now' ? 'Ended' : session.dateLabel} ·{' '}
              {!isAuthenticated
                ? 'Local Preview'
                : syncError
                  ? 'Offline'
                  : connected
                    ? 'Live Synced'
                    : 'Connecting'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 bg-kb-subtle rounded-md">
            <button
              type="button"
              onClick={() => setStageMode('whiteboard')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                stageMode === 'whiteboard' ? 'bg-kb-surface text-kb-ink shadow-xs' : 'text-kb-muted'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Whiteboard
            </button>
            <button
              type="button"
              onClick={() => setStageMode('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                stageMode === 'video' ? 'bg-kb-surface text-kb-ink shadow-xs' : 'text-kb-muted'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Live Video
              {videoCallState.inCall ? (
                (videoCallState.connectedCount || 0) > 0 ? (
                  <span className="w-2 h-2 rounded-full bg-[#B42318] animate-pulse" aria-label="Live" />
                ) : (videoCallState.connectingCount || 0) > 0 ? (
                  <span className="w-2 h-2 rounded-full bg-[#F79009] animate-pulse" aria-label="Connecting" />
                ) : null
              ) : videoCallState.hasLiveBroadcaster ? (
                <span className="w-2 h-2 rounded-full bg-[#B42318] animate-pulse" aria-label="Live" />
              ) : null}
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleHand}
            aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              handRaised
                ? 'bg-kb-brass-soft-alt border-[#9C7125] text-kb-brass-dark'
                : 'bg-kb-surface border-kb-border text-kb-muted hover:text-kb-ink'
            }`}
          >
            <Hand className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{handRaised ? 'Hand Raised' : 'Raise Hand'}</span>
          </button>

          <ThemeToggle />

          {isAuthenticated && onLogAttendance && (
            <button
              type="button"
              onClick={handleMarkAttendance}
              disabled={attendanceBusy || attendanceSaved}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-70 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {attendanceSaved ? <Check className="w-3.5 h-3.5" /> : null}
              {attendanceSaved ? 'Attendance Logged' : attendanceBusy ? 'Saving...' : 'Mark Present'}
            </button>
          )}
          {isAuthenticated && onSignOut && (
            <button
              type="button"
              onClick={() => void handleLeaveAndSignOut()}
              aria-label="Log out"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-kb-danger-text border border-[#B42318]/25 bg-kb-danger-soft rounded-md hover:bg-kb-danger-soft-alt transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          )}
        </div>
      </header>

      {/* Tutor Alerts (Student Joined / Hand Raised) — visible above Whiteboard Full Screen & Live Video */}
      {!boardFocused && tutorAlertsNode}

      {/* Sticky Recording Notification Banner (visible across Whiteboard, Video, and late joiners) */}
      {recordingState.isRecording ? (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-14 z-30 bg-[#912018] text-white border-b border-[#FDA29B]/40 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm"
        >
          <span className="inline-flex items-center gap-2 font-semibold min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shrink-0" />
            <span className="truncate">
              Recording in progress — started by {recordingState.recordingByName || 'Tutor'}
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-white/85 text-[11px]">
              Audio, video, screen share &amp; whiteboard may be recorded
            </span>
            {isStaff && isAuthenticated && localRecordingActive && stageMode !== 'video' && (
              <button
                type="button"
                onClick={() => void stopLocalRecordingRef.current?.()}
                className="px-2.5 py-1 text-[11px] font-semibold bg-white text-[#912018] rounded hover:bg-[#FEE4E2] cursor-pointer whitespace-nowrap"
              >
                Stop Recording
              </button>
            )}
          </div>
        </div>
      ) : recordingStoppedNotice ? (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-14 z-30 bg-kb-emerald-soft text-kb-emerald-text border-b border-kb-emerald-border/20 px-4 py-1.5 flex items-center justify-between gap-2 text-xs"
        >
          <span className="font-medium">{recordingStoppedNotice}</span>
          <button
            type="button"
            onClick={() => setRecordingStoppedNotice('')}
            aria-label="Dismiss recording notice"
            className="p-0.5 rounded hover:bg-[#0F4C3A]/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* Main Split Stage + Side Deck */}
      <div className="flex-1 grid lg:grid-cols-12 min-h-[calc(100vh-3.5rem)] min-w-0">
        {/* Stage (Whiteboard + persistent Video kept mounted so voice NEVER cuts out) */}
        <section className="lg:col-span-8 xl:col-span-9 min-w-0 flex flex-col border-b lg:border-b-0 lg:border-r border-kb-border">
          <div
            ref={whiteboardWrapRef}
            className={
              stageMode === 'whiteboard'
                ? boardFocused
                  ? 'fixed inset-0 z-50 bg-kb-canvas flex flex-col overflow-hidden min-w-0'
                  : 'flex-1 min-w-0 flex flex-col'
                : 'hidden'
            }
          >
              {boardFocused && tutorAlertsNode}
              {/* Live Voice Status Strip above Whiteboard */}
              {session.meetingProvider === 'Jitsi Built-In' && (
                videoCallState.inCall ? (
                  (() => {
                    const conn = videoCallState.connectedCount || 0;
                    const connecting = videoCallState.connectingCount || 0;
                    const failed = videoCallState.failedCount || 0;
                    const barClass =
                      failed > 0 && conn === 0
                        ? 'bg-[#7A271A] text-white'
                        : connecting > 0 && conn === 0
                          ? 'bg-[#9C7125] text-white'
                          : 'bg-[#0F4C3A] text-white';
                    const dotClass =
                      failed > 0 && conn === 0
                        ? 'w-2 h-2 rounded-full bg-[#FDA29B]'
                        : connecting > 0 && conn === 0
                          ? 'w-2 h-2 rounded-full bg-[#FEF0C7] animate-pulse'
                          : conn > 0
                            ? 'w-2 h-2 rounded-full bg-[#6CE9A6] animate-pulse'
                            : 'w-2 h-2 rounded-full bg-white/70';
                    const statusLabel =
                      failed > 0 && conn === 0
                        ? 'Audio/video not connected — tap Audio / Video Controls to reconnect.'
                        : connecting > 0 && conn === 0
                          ? 'Connecting live audio & video...'
                          : conn === 0
                            ? videoCallState.watchOnly
                              ? 'In live room — waiting for tutor stream to connect.'
                              : 'Broadcast ready — waiting for learners to connect.'
                            : videoCallState.watchOnly
                              ? videoCallState.speakerMuted
                                ? 'Connected to live class — sound is muted.'
                                : `Listening live while viewing the whiteboard${videoCallState.usingRelay ? ' (relay).' : '.'}`
                              : videoCallState.micMuted
                                ? 'Live class connected — your mic is currently muted.'
                                : `Your voice is LIVE (${conn} connected)${videoCallState.usingRelay ? ' via relay.' : ' while writing on the whiteboard!'}`;
                    return (
                      <div className={`${barClass} px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs`}>
                        <span className="inline-flex items-center gap-2 font-medium">
                          <span className={dotClass} />
                          {statusLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => setStageMode('video')}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-white text-[#13201B] rounded hover:bg-[#E8F0ED] cursor-pointer whitespace-nowrap"
                        >
                          Audio / Video Controls
                        </button>
                      </div>
                    );
                  })()
                ) : videoCallState.hasLiveBroadcaster ? (
                  <div className="bg-kb-danger-soft border-b border-[#B42318]/25 text-kb-danger-dark px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <span className="w-2 h-2 rounded-full bg-[#B42318] animate-pulse" />
                      Teacher is live right now — turn on audio to hear their voice while viewing this board.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStageMode('video')}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#B42318] text-white rounded hover:bg-[#912018] cursor-pointer whitespace-nowrap"
                    >
                      Turn On Live Audio
                    </button>
                  </div>
                ) : isStaff ? (
                  <div className="bg-kb-canvas border-b border-kb-border text-kb-muted px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>
                      Want learners to hear your voice while writing? Start <strong className="text-kb-ink">Go Live</strong> (or Voice Only), then come right back here.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStageMode('video')}
                      className="px-2.5 py-1 text-[11px] font-semibold border border-kb-emerald-border text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                    >
                      Start Live Voice
                    </button>
                  </div>
                ) : null
              )}

              {/* Whiteboard Toolbar */}
              {canWriteBoard ? (
                <div className="bg-kb-surface border-b border-kb-border px-3 sm:px-4 py-2 space-y-2">
                  {/* Prominent top action row so Add PDF is always visible on mobile phones */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                      <button
                        type="button"
                        title="Scroll / Move page"
                        onClick={() => setBoardInteraction('scroll')}
                        className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          boardInteraction === 'scroll'
                            ? 'bg-[#0F4C3A] text-white'
                            : 'text-kb-muted hover:bg-kb-subtle hover:text-kb-ink'
                        }`}
                      >
                        <Move className="w-3.5 h-3.5" />
                        <span>Scroll</span>
                      </button>
                      {(
                        [
                          {id: 'pen', label: 'Pen', Icon: PenTool},
                          {id: 'highlighter', label: 'Highlight', Icon: Highlighter},
                          {id: 'line', label: 'Line', Icon: Minus},
                          {id: 'rect', label: 'Rect', Icon: Square},
                          {id: 'circle', label: 'Circle', Icon: Circle},
                          {id: 'text', label: 'Text', Icon: Type},
                          {id: 'eraser', label: 'Erase', Icon: Eraser},
                        ] as const
                      ).map(({id, label, Icon}) => (
                        <button
                          key={id}
                          type="button"
                          title={label}
                          onClick={() => {
                            setTool(id);
                            setBoardInteraction('draw');
                          }}
                          className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            boardInteraction === 'draw' && tool === id
                              ? 'bg-[#0F4C3A] text-white'
                              : 'text-kb-muted hover:bg-kb-subtle hover:text-kb-ink'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">{label}</span>
                        </button>
                      ))}
                    </div>

                    <label
                      htmlFor={`kb-pdf-upload-${roomId}`}
                      title="Display a PDF textbook or past paper on the whiteboard"
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        pdfBusy ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>{pdfBusy ? 'Loading...' : boardPage ? 'Change PDF' : 'Add PDF'}</span>
                      <input
                        id={`kb-pdf-upload-${roomId}`}
                        ref={pdfInputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={handleOpenPdfFile}
                        disabled={pdfBusy}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:gap-3 flex-wrap pt-1 border-t border-[#F1F2EE]">
                    <div className="flex items-center gap-1.5">
                      {COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Color ${hex}`}
                          onClick={() => setColor(hex)}
                          className={`w-5 h-5 rounded-full border cursor-pointer ${
                            color === hex ? 'ring-2 ring-offset-1 ring-kb-emerald-border border-kb-ink' : 'border-kb-border-strong'
                          }`}
                          style={{backgroundColor: hex}}
                        />
                      ))}
                    </div>

                    <label className="hidden sm:flex items-center gap-1.5 text-[11px] text-kb-muted">
                      <span>Size {strokeWidth}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={strokeWidth}
                        onChange={(e) => setStrokeWidth(Number(e.target.value))}
                        className="w-16 accent-[#0F4C3A]"
                      />
                    </label>

                    <select
                      value={boardTheme}
                      onChange={(e) => handleThemeChange(e.target.value as BoardTheme)}
                      disabled={Boolean(boardPage)}
                      className="text-xs border border-kb-border rounded px-2 py-1 bg-kb-surface text-kb-ink disabled:opacity-50"
                    >
                      <option value="whiteboard">Whiteboard</option>
                      <option value="grid">Graph Grid</option>
                      <option value="chalkboard">Chalkboard</option>
                    </select>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Undo"
                        onClick={handleUndo}
                        className="p-1.5 text-kb-muted hover:text-kb-ink hover:bg-kb-subtle rounded cursor-pointer"
                      >
                        <Undo2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Export PNG"
                        onClick={handleExportPng}
                        className="p-1.5 text-kb-muted hover:text-kb-ink hover:bg-kb-subtle rounded cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Clear Ink"
                        onClick={handleClearBoard}
                        className="p-1.5 text-kb-danger-text hover:bg-kb-danger-soft-alt rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={toggleBoardFocus}
                        title={boardFocused ? 'Exit Full Screen' : 'Full Screen Whiteboard'}
                        aria-label={boardFocused ? 'Exit full screen whiteboard' : 'Full screen whiteboard'}
                        aria-pressed={boardFocused}
                        className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          boardFocused
                            ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                            : 'text-kb-ink border-kb-border bg-kb-surface hover:bg-kb-subtle'
                        }`}
                      >
                        {boardFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                        <span className={boardFocused ? 'inline' : 'hidden sm:inline'}>
                          {boardFocused ? 'Exit' : 'Full Screen'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-kb-surface border-b border-kb-border px-4 py-2 flex flex-wrap items-center justify-end gap-2">
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      title="Export PNG"
                      onClick={handleExportPng}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-kb-ink border border-kb-border rounded hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export PNG
                    </button>
                    <button
                      type="button"
                      onClick={toggleBoardFocus}
                      title={boardFocused ? 'Exit Full Screen' : 'Full Screen Whiteboard'}
                      aria-label={boardFocused ? 'Exit full screen whiteboard' : 'Full screen whiteboard'}
                      aria-pressed={boardFocused}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border rounded transition-colors cursor-pointer whitespace-nowrap ${
                        boardFocused
                          ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                          : 'text-kb-ink border-kb-border bg-kb-surface hover:bg-kb-subtle'
                      }`}
                    >
                      {boardFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                      {boardFocused ? 'Exit Full Screen' : 'Full Screen'}
                    </button>
                  </div>
                </div>
              )}

              {pdfError && (
                <div className="px-4 py-2 bg-kb-danger-soft border-b border-[#B42318]/25 text-xs text-kb-danger-text flex items-center justify-between gap-2">
                  <span>{pdfError}</span>
                  <button
                    type="button"
                    onClick={() => setPdfError('')}
                    aria-label="Dismiss PDF message"
                    className="p-0.5 hover:bg-kb-danger-soft-alt rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {boardPage && (
                <div className="bg-kb-subtle border-b border-kb-border-strong px-2.5 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <BookOpen className="w-3.5 h-3.5 text-kb-emerald-text shrink-0" />
                    <span className="font-semibold text-kb-ink truncate max-w-[180px] sm:max-w-[260px]">
                      {boardPage.title}
                    </span>
                    <span className="text-kb-muted whitespace-nowrap">
                      Page {boardPage.pageNumber} / {boardPage.totalPages}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWriteBoard && localPdfMeta && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={pdfBusy || boardPage.pageNumber <= 1}
                          onClick={() => void handleChangePdfPage(boardPage.pageNumber - 1)}
                          aria-label="Previous PDF page"
                          className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold bg-kb-surface border border-kb-border-strong text-kb-ink rounded hover:bg-kb-emerald-soft disabled:opacity-45 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Prev
                        </button>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = Number(pdfPageInput);
                            if (Number.isFinite(n)) void handleChangePdfPage(n);
                          }}
                          className="flex items-center"
                        >
                          <input
                            type="number"
                            min={1}
                            max={localPdfMeta.totalPages}
                            value={pdfPageInput}
                            onChange={(e) => setPdfPageInput(e.target.value)}
                            aria-label="Jump to page number"
                            className="w-12 px-1.5 py-1 text-[11px] text-center bg-kb-surface border border-kb-border-strong rounded focus:outline-none focus:border-kb-emerald-border"
                          />
                        </form>
                        <button
                          type="button"
                          disabled={pdfBusy || boardPage.pageNumber >= localPdfMeta.totalPages}
                          onClick={() => void handleChangePdfPage(boardPage.pageNumber + 1)}
                          aria-label="Next PDF page"
                          className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold bg-kb-surface border border-kb-border-strong text-kb-ink rounded hover:bg-kb-emerald-soft disabled:opacity-45 cursor-pointer"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {canWriteBoard && (
                      <div className="inline-flex items-center p-0.5 bg-kb-surface border border-kb-border-strong rounded">
                        <button
                          type="button"
                          onClick={() => setBoardInteraction('draw')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                            boardInteraction === 'draw'
                              ? 'bg-[#0F4C3A] text-white'
                              : 'text-kb-muted hover:text-kb-ink'
                          }`}
                        >
                          <PenTool className="w-3 h-3" />
                          Draw
                        </button>
                        <button
                          type="button"
                          onClick={() => setBoardInteraction('scroll')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                            boardInteraction === 'scroll'
                              ? 'bg-[#0F4C3A] text-white'
                              : 'text-kb-muted hover:text-kb-ink'
                          }`}
                        >
                          <Move className="w-3 h-3" />
                          Scroll
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-0.5 bg-kb-surface border border-kb-border-strong rounded px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => setPdfZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                        aria-label="Zoom out"
                        className="p-0.5 text-kb-muted hover:text-kb-ink cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] font-mono tabular-nums px-1 text-kb-ink">
                        {Math.round(pdfZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setPdfZoom((z) => Math.min(2, Math.round((z + 0.25) * 100) / 100))}
                        aria-label="Zoom in"
                        className="p-0.5 text-kb-muted hover:text-kb-ink cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {canWriteBoard && (
                      <>
                        {!localPdfMeta && (
                          <label
                            htmlFor={`kb-pdf-upload-${roomId}`}
                            className="px-2 py-1 text-[11px] font-semibold bg-kb-surface border border-kb-emerald-border/35 text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                          >
                            Re-open File to Flip
                          </label>
                        )}
                        <button
                          type="button"
                          disabled={pdfBusy}
                          onClick={handleClearBoard}
                          className="px-2 py-1 text-[11px] font-semibold bg-kb-surface border border-kb-border-strong text-kb-ink rounded hover:bg-kb-canvas disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          Clear Ink
                        </button>
                        <button
                          type="button"
                          disabled={pdfBusy}
                          onClick={() => void handleClosePdfBook()}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-[#B42318]/30 text-kb-danger-text bg-kb-danger-soft rounded hover:bg-kb-danger-soft-alt disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <X className="w-3 h-3" />
                          Close Book
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {boardPage && canWriteBoard && (
                <div className="sm:hidden px-3 py-1 bg-kb-canvas border-b border-kb-border text-[11px] text-kb-muted">
                  {boardInteraction === 'scroll'
                    ? 'Scroll mode: drag with 1 finger to move around the PDF. Tap Draw to write.'
                    : 'Draw mode: 1 finger writes on the PDF · 2 fingers scroll the PDF.'}
                </div>
              )}

              {/* Interactive Canvas Surface */}
              {boardPage ? (
                <div
                  ref={pdfScrollRef}
                  className={`relative flex-1 w-full max-w-full min-w-0 ${
                    boardFocused ? 'min-h-0' : 'min-h-[320px] max-h-[78dvh] sm:max-h-[calc(100vh-11rem)]'
                  } overflow-auto bg-[#E8EBE6] dark:bg-[#0B110E] p-1 sm:p-3 select-none touch-auto ${
                    canWriteBoard && boardInteraction === 'scroll' ? 'cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <div
                    className="relative mx-auto bg-white shadow-sm border border-kb-border-strong box-border"
                    style={{
                      width: `${Math.round(pdfZoom * 100)}%`,
                      maxWidth: pdfZoom <= 1 ? '100%' : 'none',
                      aspectRatio: `${boardPage.width} / ${boardPage.height}`,
                    }}
                  >
                    <img
                      src={boardPage.imageDataUrl}
                      alt={`${boardPage.title} — Page ${boardPage.pageNumber}`}
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none bg-white"
                    />
                    <canvas
                      ref={canvasRef}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerCancel}
                      onPointerLeave={handlePointerUp}
                      className={`absolute inset-0 w-full h-full block ${
                        canWriteBoard && boardInteraction === 'draw'
                          ? 'touch-none cursor-crosshair'
                          : 'pointer-events-none cursor-default'
                      }`}
                    />
                    {canWriteBoard && textDraft && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!canWriteBoard) return;
                          const val = textDraft.value.trim();
                          if (val) {
                            emitStroke({
                              id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                              tool: 'text',
                              color,
                              width: strokeWidth,
                              startX: textDraft.x,
                              startY: textDraft.y,
                              text: val.slice(0, 200),
                              authorId: userId,
                              authorName: userName,
                              createdAt: Date.now(),
                            });
                          }
                          setTextDraft(null);
                        }}
                        className="absolute z-10 flex items-center gap-1.5 bg-kb-surface border border-kb-border shadow-md rounded-md p-1.5"
                        style={{
                          left: `${Math.min(72, Math.max(4, textDraft.x * 100))}%`,
                          top: `${Math.min(82, Math.max(4, textDraft.y * 100))}%`,
                        }}
                      >
                        <input
                          autoFocus
                          type="text"
                          value={textDraft.value}
                          onChange={(e) => setTextDraft({...textDraft, value: e.target.value})}
                          placeholder="Type equation or note..."
                          className="px-2 py-1 text-xs border border-kb-border rounded focus:outline-none focus:border-kb-emerald-border w-44"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => setTextDraft(null)}
                          className="px-1.5 py-1 text-xs text-kb-muted cursor-pointer"
                        >
                          Cancel
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              ) : (
                <div className={`relative flex-1 ${boardFocused ? 'min-h-0' : 'min-h-[420px]'} overflow-hidden select-none`}>
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    onPointerLeave={handlePointerUp}
                    className={`w-full h-full block ${
                      canWriteBoard && boardInteraction === 'draw'
                        ? 'touch-none cursor-crosshair'
                        : 'pointer-events-none cursor-default'
                    }`}
                  />
                  {canWriteBoard && textDraft && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!canWriteBoard) return;
                        const val = textDraft.value.trim();
                        if (val) {
                          emitStroke({
                            id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            tool: 'text',
                            color,
                            width: strokeWidth,
                            startX: textDraft.x,
                            startY: textDraft.y,
                            text: val.slice(0, 200),
                            authorId: userId,
                            authorName: userName,
                            createdAt: Date.now(),
                          });
                        }
                        setTextDraft(null);
                      }}
                      className="absolute z-10 flex items-center gap-1.5 bg-kb-surface border border-kb-border shadow-md rounded-md p-1.5"
                      style={{
                        left: `${Math.min(72, Math.max(4, textDraft.x * 100))}%`,
                        top: `${Math.min(82, Math.max(4, textDraft.y * 100))}%`,
                      }}
                    >
                      <input
                        autoFocus
                        type="text"
                        value={textDraft.value}
                        onChange={(e) => setTextDraft({...textDraft, value: e.target.value})}
                        placeholder="Type equation or note..."
                        className="px-2 py-1 text-xs border border-kb-border rounded focus:outline-none focus:border-kb-emerald-border w-44"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextDraft(null)}
                        className="px-1.5 py-1 text-xs text-kb-muted cursor-pointer"
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                </div>
              )}
          </div>
          <div className={stageMode === 'video' ? 'flex-1 bg-[#13201B] flex flex-col' : 'hidden'}>
              {session.meetingProvider === 'Jitsi Built-In' ? (
                <SfuVideoPanel
                  key={`sfu-${roomId}`}
                  roomId={roomId}
                  subject={session.subject}
                  courseTitle={session.courseTitle}
                  userId={userId}
                  userName={userName}
                  userRole={userRole}
                  isStaff={isStaff}
                  isAdmin={isAdmin}
                  isAuthenticated={isAuthenticated}
                  onCallStateChange={setVideoCallState}
                  onStartLiveClass={onStartLiveClass}
                  onEndLiveClass={onEndLiveClass}
                  onSignIn={onSignIn}
                  onLeavePresence={() => {
                    if (isAuthenticated && !removedByTutorRef.current) {
                      void removeClassroomParticipant(roomId, userId);
                    }
                  }}
                  onRejoinPresence={() => {
                    if (isAuthenticated && !removedByTutorRef.current) {
                      void upsertClassroomParticipant(roomId, {
                        uid: userId,
                        name: userName,
                        role: userRole,
                        color: myColor,
                        handRaised: handRaisedRef.current,
                        ...(isStaff ? {canSpeak: true} : {}),
                      }).catch(() => {});
                    }
                  }}
                  handRaised={handRaised}
                  onToggleHand={handleToggleHand}
                  canSpeakByTutor={canSpeakByTutor}
                  forceMutedByTutor={forceMutedByTutor}
                  removedByTutor={removedByTutor}
                  moderationParticipants={activeParticipants}
                  onAllowSpeak={handleAllowSpeak}
                  onAllowCamera={handleAllowCamera}
                  onMuteParticipant={handleMuteParticipant}
                  onRemoveParticipant={handleRemoveParticipant}
                  recordingState={recordingState}
                  onSetRecordingState={async (nextState) => {
                    if (!isStaff || !isAuthenticated) {
                      throw new Error('Only tutors and administrators can control recording.');
                    }
                    await setRoomRecordingState(roomId, boardThemeRef.current, nextState);
                  }}
                  onLocalRecordingChange={setLocalRecordingActive}
                  registerStopRecordingHandler={(fn) => {
                    stopLocalRecordingRef.current = fn;
                  }}
                  getBoardSnapshot={() => ({
                    stageMode: stageModeRef.current,
                    canvas: canvasRef.current,
                    pdfImageUrl: boardPageRef.current?.imageDataUrl || null,
                    pdfWidth: boardPageRef.current?.width || 0,
                    pdfHeight: boardPageRef.current?.height || 0,
                    boardTitle: boardPageRef.current?.title || '',
                    boardPageNumber: boardPageRef.current?.pageNumber || 1,
                    boardTotalPages: boardPageRef.current?.totalPages || 1,
                    boardTheme: boardThemeRef.current,
                  })}
                />
              ) : (
                <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
                  <div className="max-w-md w-full bg-kb-surface rounded-lg p-6 sm:p-8 text-center space-y-4">
                    <Video className="w-10 h-10 text-kb-emerald-text mx-auto" />
                    <h2 className="font-serif text-2xl font-semibold text-kb-ink">
                      {session.meetingProvider} Session
                    </h2>
                    <p className="text-sm text-kb-muted">
                      {session.subject} · This class uses an external {session.meetingProvider} link. Launch the call below while keeping the shared whiteboard and chat open here.
                    </p>
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                      <a
                        href={activeVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C]"
                      >
                        Join {session.meetingProvider} Call
                        <ExternalLink className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={handleCopyVideoLink}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-kb-border text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                      >
                        {linkCopied ? <Check className="w-3.5 h-3.5 text-kb-emerald-text" /> : <Copy className="w-3.5 h-3.5" />}
                        {linkCopied ? 'Copied!' : 'Copy Link'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
          </div>
        </section>

        {/* Right Side Deck: Chat / Comments / People / Notes */}
        <aside className="lg:col-span-4 xl:col-span-3 min-w-0 bg-kb-surface flex flex-col max-h-[600px] lg:max-h-[calc(100vh-3.5rem)]">
          <div className="grid grid-cols-4 border-b border-kb-border text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setSideTab('chat')}
              className={`py-3 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                sideTab === 'chat' ? 'border-kb-emerald-border text-kb-ink' : 'border-transparent text-kb-muted'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab('comments')}
              className={`py-3 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                sideTab === 'comments' ? 'border-kb-emerald-border text-kb-ink' : 'border-transparent text-kb-muted'
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
              <span>Comments</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab('people')}
              className={`py-3 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                sideTab === 'people' ? 'border-kb-emerald-border text-kb-ink' : 'border-transparent text-kb-muted'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>({activeParticipants.length})</span>
              {isStaff &&
                activeParticipants.some(
                  (p) => p.userId !== userId && !isStaffRoleLabel(p.role) && p.handRaised,
                ) && (
                  <Hand
                    aria-label="Student hand raised"
                    className="w-3 h-3 text-kb-brass-text shrink-0"
                  />
                )}
            </button>
            <button
              type="button"
              onClick={() => setSideTab('resources')}
              className={`py-3 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                sideTab === 'resources' ? 'border-kb-emerald-border text-kb-ink' : 'border-transparent text-kb-muted'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Notes</span>
            </button>
          </div>

          {sideTab === 'chat' && (
            <>
              {!isAuthenticated ? (
                <div className="px-3 py-2 bg-kb-brass-soft border-b border-[#9C7125]/25 text-[11px] text-kb-brass-dark">
                  Preview mode — sign in through the portal so others can see your questions.
                </div>
              ) : syncError || !connected ? (
                <div className="px-3 py-2 bg-kb-danger-soft border-b border-[#B42318]/25 text-[11px] text-kb-danger-text">
                  {syncError || 'Connecting to live room chat...'} (Room: <span className="font-mono">{roomId}</span>)
                </div>
              ) : (
                <div className="px-3 py-1.5 bg-kb-canvas border-b border-kb-border text-[10px] text-kb-muted">
                  Synced to everyone in room <span className="font-mono font-semibold text-kb-ink">{roomId}</span>.
                </div>
              )}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map((m) => (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-[11px] text-kb-muted">
                      <span className="font-semibold text-kb-ink">
                        {m.senderName} <span className="font-normal text-kb-muted">· {m.senderRole}</span>
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(m.timestamp).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                      </span>
                    </div>
                    <p className="text-sm text-kb-ink leading-relaxed break-words">{m.text}</p>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              {chatError && (
                <div className="px-3 py-2 bg-kb-danger-soft border-t border-[#B42318]/25 text-[11px] text-kb-danger-text">
                  {chatError}
                </div>
              )}
              {typingLabel && (
                <div className="px-4 py-1.5 text-[11px] font-medium text-kb-emerald-text bg-kb-canvas border-t border-kb-border flex items-center gap-1.5">
                  <span className="inline-flex gap-0.5" aria-hidden="true">
                    <span className="w-1 h-1 rounded-full bg-[#0F4C3A] animate-bounce" />
                    <span className="w-1 h-1 rounded-full bg-[#0F4C3A] animate-bounce [animation-delay:120ms]" />
                    <span className="w-1 h-1 rounded-full bg-[#0F4C3A] animate-bounce [animation-delay:240ms]" />
                  </span>
                  <span className="truncate">{typingLabel}</span>
                </div>
              )}
              <form onSubmit={handleSendChat} className="p-3 border-t border-kb-border flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => handleChatInputChange(e.target.value)}
                  disabled={chatSending}
                  placeholder="Ask a question or post notes..."
                  className="flex-1 px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={chatSending || !chatInput.trim()}
                  aria-label="Send message"
                  className="p-2 bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}

          {sideTab === 'comments' && (
            <>
              <div className="px-3 py-2 bg-kb-canvas border-b border-kb-border text-[11px] text-kb-muted">
                {isAuthenticated
                  ? 'Shared lesson comments — both tutors and students can post and read comments here.'
                  : 'Sign in through the portal to post and read shared lesson comments.'}
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {comments.length === 0 ? (
                  <p className="text-sm text-kb-muted py-4">
                    No comments yet. Post a comment, question, or reflection about this lesson below.
                  </p>
                ) : (
                  comments.map((c) => {
                    const canDelete = isAuthenticated && (isStaff || c.authorId === userId);
                    return (
                      <div key={c.id} className="rounded-md border border-kb-border bg-kb-canvas p-3 space-y-1.5">
                        <div className="flex items-start justify-between gap-2 text-[11px] text-kb-muted">
                          <div className="min-w-0">
                            <span className="font-semibold text-kb-ink">{c.authorName}</span>{' '}
                            <span className="text-kb-muted">· {c.authorRole}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono tabular-nums">
                              {new Date(c.timestamp).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                            </span>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(c.id)}
                                title="Delete comment"
                                aria-label="Delete comment"
                                className="p-0.5 text-kb-muted hover:text-kb-danger-text cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-kb-ink leading-relaxed whitespace-pre-wrap break-words">
                          {c.text}
                        </p>
                      </div>
                    );
                  })
                )}
                <div ref={commentsEndRef} />
              </div>
              {commentError && (
                <div className="px-3 py-2 bg-kb-danger-soft border-t border-[#B42318]/25 text-[11px] text-kb-danger-text">
                  {commentError}
                </div>
              )}
              <form onSubmit={handlePostComment} className="p-3 border-t border-kb-border space-y-2">
                <textarea
                  rows={2}
                  maxLength={800}
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  disabled={!isAuthenticated || commentSending}
                  placeholder={isAuthenticated ? 'Write a comment for your tutor and classmates...' : 'Sign in to post a comment'}
                  className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border disabled:opacity-60 resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-kb-muted">{commentInput.length}/800</span>
                  <button
                    type="submit"
                    disabled={!isAuthenticated || commentSending || !commentInput.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {commentSending ? 'Posting...' : 'Post Comment'}
                  </button>
                </div>
              </form>
            </>
          )}

          {sideTab === 'people' && (
            <div className="flex-1 overflow-y-auto p-4 divide-y divide-[#E2E5DE]">
              {moderationError && (
                <div className="mb-3 px-3 py-2 rounded bg-kb-danger-soft border border-[#B42318]/25 text-[11px] text-kb-danger-text">
                  {moderationError}
                </div>
              )}
              {activeParticipants.length === 0 ? (
                <p className="text-sm text-kb-muted py-4">Connecting to live room roster...</p>
              ) : (
                activeParticipants.map((p) => {
                    const isSelf = p.userId === userId;
                    const peerIsStaff = isStaffRoleLabel(p.role);
                    const canModeratePeer = isStaff && isAuthenticated && !isSelf && !peerIsStaff;
                    const busy = moderationBusyUid === p.userId;
                    return (
                      <div key={p.clientId} className="py-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-kb-ink truncate">
                              {p.name}
                              {isSelf && <span className="text-xs font-normal text-kb-muted"> (You)</span>}
                            </p>
                            <p className="text-xs text-kb-muted">{p.role}</p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {p.handRaised && (
                              <span className="text-[11px] font-semibold text-kb-brass-dark whitespace-nowrap">
                                Hand Raised
                              </span>
                            )}
                            {!peerIsStaff && (
                              <span
                                className={`text-[10px] font-medium whitespace-nowrap ${
                                  p.canSpeak && !p.forceMuted ? 'text-kb-emerald-text' : 'text-kb-muted'
                                }`}
                              >
                                {p.canSpeak && !p.forceMuted ? 'Allowed to Speak' : 'Muted'}
                              </span>
                            )}
                          </div>
                        </div>
                        {canModeratePeer && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {p.canSpeak && !p.forceMuted ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleMuteParticipant(p.userId).catch(() => {})}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-kb-border text-kb-ink rounded hover:bg-kb-subtle disabled:opacity-50 cursor-pointer"
                              >
                                <MicOff className="w-3 h-3" />
                                Mute
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleAllowSpeak(p.userId, true).catch(() => {})}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] disabled:opacity-50 cursor-pointer"
                              >
                                <Mic className="w-3 h-3" />
                                Allow Speak
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRemoveParticipant(p.userId).catch(() => {})}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-[#B42318]/30 text-kb-danger-text bg-kb-danger-soft rounded hover:bg-kb-danger-soft-alt disabled:opacity-50 cursor-pointer"
                            >
                              <UserX className="w-3 h-3" />
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          )}

          {sideTab === 'resources' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {sessionResources.length === 0 ? (
                <p className="text-sm text-kb-muted">No handouts attached to this class yet.</p>
              ) : (
                sessionResources.map((res) => (
                  <div key={res.id} className="border-b border-kb-border pb-4 last:border-b-0 space-y-1">
                    <p className="text-[11px] text-kb-muted">{res.kind} · {res.authorName}</p>
                    <h3 className="text-sm font-semibold text-kb-ink">{res.title}</h3>
                    <p className="text-xs text-kb-muted leading-relaxed">{res.summary}</p>
                    {res.url && (
                      <a
                        href={res.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-kb-emerald-text underline underline-offset-4 pt-1"
                      >
                        Open Link
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
