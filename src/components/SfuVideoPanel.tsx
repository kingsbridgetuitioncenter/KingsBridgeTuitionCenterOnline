import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Activity,
  Camera,
  CameraOff,
  Check,
  Copy,
  Disc,
  Download,
  Eye,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  PhoneOff,
  Radio,
  RefreshCw,
  Share2,
  Square,
  SwitchCamera,
  UserX,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {buildWhatsAppUrl} from '../lib/catalog';
import {
  ClassroomRecorder,
  detectRecordingFormat,
  formatRecordingBytes,
  formatRecordingDuration,
  triggerBlobDownload,
  type RecordingBoardSnapshot,
  type RecordingFormatInfo,
  type RecordingResult,
  type RecordingSourcesSnapshot,
} from '../lib/classroomRecorder';
import {PARTICIPANT_STALE_MS, type ClassroomRecordingState} from '../lib/classroomService';
import type {VideoCallState} from './BuiltInVideoPanel';
import {
  SfuApiError,
  SfuSessionQueue,
  closeSfuTracks,
  createSfuSession,
  fetchSfuParticipants,
  fetchSfuPublishedTracks,
  getSfuWorkerUrl,
  joinSfuRoom,
  leaveSfuRoom,
  leaveSfuRoomBeacon,
  makeTrackName,
  publishSfuTracks,
  registerSfuRoom,
  renegotiateSfuSession,
  subscribeSfuTracks,
  waitForLocalIceGathering,
  type SfuParticipant,
  type SfuPublishedTrack,
  type SfuTrackKind,
  type SfuTrackPurpose,
} from '../lib/sfuService';

interface ClassroomModerationParticipant {
  userId: string;
  name: string;
  role: string;
  handRaised: boolean;
  canSpeak?: boolean;
  forceMuted?: boolean;
  removed?: boolean;
  joinedAt?: number;
}

export interface SfuVideoPanelProps {
  roomId: string;
  subject: string;
  courseTitle: string;
  userId: string;
  userName: string;
  userRole: string;
  isStaff?: boolean;
  isAdmin?: boolean;
  isAuthenticated: boolean;
  onCallStateChange?: (state: VideoCallState) => void;
  onStartLiveClass?: () => Promise<void> | void;
  onEndLiveClass?: () => Promise<void> | void;
  onSignIn?: () => void;
  onLeavePresence?: () => void;
  onRejoinPresence?: () => void;
  handRaised?: boolean;
  onToggleHand?: () => void;
  canSpeakByTutor?: boolean;
  forceMutedByTutor?: boolean;
  removedByTutor?: boolean;
  moderationParticipants?: ClassroomModerationParticipant[];
  onAllowSpeak?: (targetUid: string, allow: boolean) => Promise<void> | void;
  onAllowCamera?: (targetUid: string, allowCamera: boolean) => Promise<void> | void;
  onMuteParticipant?: (targetUid: string) => Promise<void> | void;
  onRemoveParticipant?: (targetUid: string) => Promise<void> | void;
  recordingState?: ClassroomRecordingState;
  onSetRecordingState?: (state: ClassroomRecordingState) => Promise<void>;
  onLocalRecordingChange?: (active: boolean) => void;
  registerStopRecordingHandler?: (handler: (() => Promise<void>) | null) => void;
  getBoardSnapshot?: () => RecordingBoardSnapshot;
}

interface PublishedLocalTrack {
  purpose: SfuTrackPurpose;
  kind: SfuTrackKind;
  mid: string;
  trackName: string;
  track: MediaStreamTrack;
  transceiver: RTCRtpTransceiver;
}

interface SubscribedRemoteMeta {
  key: string; // `${sessionId}:${trackName}`
  tileKey: string; // `${ownerUid}` or `${ownerUid}:screen`
  ownerUid: string;
  ownerName: string;
  ownerRole: string;
  sessionId: string;
  trackName: string;
  mid: string;
  kind: SfuTrackKind;
  purpose: SfuTrackPurpose;
}

interface SfuRemoteTile {
  tileKey: string;
  ownerUid: string;
  name: string;
  role: string;
  isScreen: boolean;
  isHost: boolean;
  stream: MediaStream | null;
  hasAudio: boolean;
  hasVideo: boolean;
}

const POLL_INTERVAL_MS = 3500;
const PARTICIPANT_POLL_MS = 4000;
const SFU_RTC_CONFIG: RTCConfiguration = {
  iceServers: [{urls: 'stun:stun.l.google.com:19302'}],
};

function isHostRole(role: string): boolean {
  const lower = (role || '').toLowerCase();
  return (
    lower.includes('director') ||
    lower.includes('admin') ||
    lower.includes('tutor') ||
    lower.includes('developer') ||
    lower.includes('head of') ||
    lower.includes('coordinator') ||
    lower.includes('teacher')
  );
}

async function acquireMedia(constraints: {
  audio: boolean | MediaTrackConstraints;
  video: boolean | MediaTrackConstraints;
}): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    const errName = (err as {name?: string})?.name || '';
    if (errName !== 'OverconstrainedError' && errName !== 'ConstraintNotSatisfiedError') {
      throw err;
    }
    const videoPref = constraints.video;
    const facingOnly =
      videoPref && typeof videoPref === 'object' && 'facingMode' in videoPref && videoPref.facingMode
        ? {facingMode: videoPref.facingMode}
        : Boolean(videoPref);
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: constraints.audio ? true : false,
        video: facingOnly,
      });
    } catch {
      return navigator.mediaDevices.getUserMedia({
        audio: constraints.audio ? true : false,
        video: Boolean(constraints.video),
      });
    }
  }
}

function SfuRemoteVideoTile({
  tile,
  speakerMuted,
  connState,
  isFeatured = false,
}: {
  tile: SfuRemoteTile;
  speakerMuted: boolean;
  connState: string;
  isFeatured?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const hasLiveVideo = Boolean(
    tile.stream && tile.stream.getVideoTracks().some((t) => t.readyState === 'live'),
  );
  const isConnected = connState === 'connected';

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');
      if (tile.stream && hasLiveVideo) {
        if (videoEl.srcObject !== tile.stream) {
          videoEl.srcObject = tile.stream;
        }
        void videoEl.play().catch(() => {});
      } else if (!hasLiveVideo && videoEl.srcObject) {
        videoEl.srcObject = null;
      }
    }
    const audioEl = audioRef.current;
    if (audioEl) {
      audioEl.setAttribute('playsinline', 'true');
      audioEl.setAttribute('webkit-playsinline', 'true');
      if (tile.stream && tile.hasAudio) {
        if (audioEl.srcObject !== tile.stream) {
          audioEl.srcObject = tile.stream;
        }
        audioEl.muted = speakerMuted;
        if (speakerMuted) {
          setAudioBlocked(false);
        } else {
          void audioEl
            .play()
            .then(() => setAudioBlocked(false))
            .catch(() => setAudioBlocked(true));
        }
      }
    }
  }, [tile.stream, tile.hasAudio, hasLiveVideo, speakerMuted]);

  const handleEnableAudio = () => {
    if (audioRef.current) {
      audioRef.current.muted = false;
      void audioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => {});
    }
    if (videoRef.current) {
      void videoRef.current.play().catch(() => {});
    }
  };

  const handleFullScreen = () => {
    const el = videoRef.current || containerRef.current;
    if (el?.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative bg-[#0D1713] border border-white/10 rounded-lg overflow-hidden flex items-center justify-center ${
        isFeatured ? 'w-full min-h-[300px] sm:min-h-[420px] flex-1' : 'aspect-video'
      }`}
    >
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-contain bg-black"
        />
      ) : isFeatured ? (
        <div className="flex flex-col items-center gap-2 text-white/80 p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-[#0F4C3A] border border-white/20 flex items-center justify-center font-serif text-2xl font-semibold text-white">
            {tile.name.trim().slice(0, 1).toUpperCase() || 'T'}
          </div>
          <p className="text-sm font-semibold text-white/95">{tile.name}</p>
          <p className="text-xs text-white/65">
            {isConnected
              ? tile.hasAudio
                ? 'Live voice connected'
                : 'Waiting for media frames...'
              : 'Connecting to stream...'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 text-white/80 px-2 py-6 text-center">
          <div className="w-9 h-9 rounded-full bg-[#0F4C3A] border border-white/20 flex items-center justify-center font-serif text-sm font-semibold text-white">
            {tile.name.trim().slice(0, 1).toUpperCase() || 'T'}
          </div>
          {!isConnected && (
            <p className="text-[10px] text-white/60 leading-none">Connecting…</p>
          )}
        </div>
      )}
      <audio ref={audioRef} autoPlay playsInline muted={speakerMuted} className="sr-only" />
      {audioBlocked && !speakerMuted && tile.hasAudio && (
        <button
          type="button"
          onClick={handleEnableAudio}
          className="absolute inset-x-0 top-10 mx-auto w-fit z-10 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#B42318] text-white rounded-lg shadow-lg hover:bg-[#912018] cursor-pointer"
        >
          <Volume2 className="w-4 h-4" />
          Tap to Hear Sound
        </button>
      )}
      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white rounded ${
              isConnected ? 'bg-[#B42318]' : 'bg-[#9C7125]'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            {tile.isScreen ? 'Screen' : tile.isHost ? 'Live Tutor' : 'Speaker'}
          </span>
        </div>
        {hasLiveVideo && (
          <button
            type="button"
            onClick={handleFullScreen}
            title="Full screen"
            className="p-1.5 rounded bg-black/60 text-white hover:bg-black/80 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
        <span className="px-2 py-0.5 text-[11px] font-medium bg-black/65 text-white rounded truncate">
          {tile.name} · {tile.role}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 text-white/90">
          {tile.hasAudio ? (
            <Mic className="w-3 h-3 text-[#6CE9A6]" />
          ) : (
            <MicOff className="w-3 h-3 text-[#FDA29B]" />
          )}
        </span>
      </div>
    </div>
  );
}

export function SfuVideoPanel({
  roomId,
  subject,
  courseTitle,
  userId,
  userName,
  userRole,
  isStaff = false,
  isAuthenticated,
  onCallStateChange,
  onStartLiveClass,
  onEndLiveClass,
  onSignIn,
  onLeavePresence,
  onRejoinPresence,
  handRaised = false,
  onToggleHand,
  canSpeakByTutor = false,
  forceMutedByTutor = false,
  removedByTutor = false,
  moderationParticipants = [],
  onAllowSpeak,
  onAllowCamera,
  onMuteParticipant,
  onRemoveParticipant,
  recordingState,
  onSetRecordingState,
  onLocalRecordingChange,
  registerStopRecordingHandler,
  getBoardSnapshot,
}: SfuVideoPanelProps) {
  const workerUrl = getSfuWorkerUrl();

  const [inCall, setInCall] = useState(false);
  const [watchOnly, setWatchOnly] = useState(true);
  const [joining, setJoining] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [connState, setConnState] = useState<string>('new');
  const [iceState, setIceState] = useState<string>('new');
  const [trackVersion, setTrackVersion] = useState(0);
  const [micMuted, setMicMuted] = useState(true);
  const [micBusy, setMicBusy] = useState(false);
  const [camOff, setCamOff] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [errorMsg, setErrorMsg] = useState('');
  const [partialNotice, setPartialNotice] = useState('');
  const [endedNotice, setEndedNotice] = useState('');
  const [backendMissing, setBackendMissing] = useState(false);
  const [canRetrySfu, setCanRetrySfu] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showParticipantsBar, setShowParticipantsBar] = useState(isStaff);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [busyModerationUid, setBusyModerationUid] = useState<string | null>(null);
  const [recordingActive, setRecordingActive] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [showRecordConfirm, setShowRecordConfirm] = useState(false);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [recordingFormat, setRecordingFormat] = useState<RecordingFormatInfo>(() =>
    detectRecordingFormat(),
  );
  const [recordingNotice, setRecordingNotice] = useState('');
  const [recordingError, setRecordingError] = useState('');
  const [savedRecording, setSavedRecording] = useState<RecordingResult | null>(null);

  const [sfuParticipants, setSfuParticipants] = useState<SfuParticipant[]>([]);
  const [remoteTracksList, setRemoteTracksList] = useState<SfuPublishedTrack[]>([]);
  const [remoteTiles, setRemoteTiles] = useState<SfuRemoteTile[]>([]);
  const [localVideoVersion, setLocalVideoVersion] = useState(0);
  const [myCanSpeak, setMyCanSpeak] = useState(isStaff);
  const [myCanPublishCamera, setMyCanPublishCamera] = useState(isStaff);
  const [myForceMuted, setMyForceMuted] = useState(false);
  const [myRemoved, setMyRemoved] = useState(false);
  const [hasPublishedMic, setHasPublishedMic] = useState(false);
  const [hasPublishedCam, setHasPublishedCam] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const sessionIdRef = useRef('');
  const inCallRef = useRef(false);
  const queueRef = useRef(new SfuSessionQueue());
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localPreviewStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const publishedRef = useRef<Map<SfuTrackPurpose, PublishedLocalTrack>>(new Map());
  const subscribedRef = useRef<Map<string, SubscribedRemoteMeta>>(new Map());
  const midToSubRef = useRef<Map<string, SubscribedRemoteMeta>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const trackVersionRef = useRef(0);
  const failedSubRetryAtRef = useRef<Map<string, number>>(new Map());
  const pollTimerRef = useRef<number | null>(null);
  const participantTimerRef = useRef<number | null>(null);
  const backendMissingRef = useRef(false);
  const onStartLiveClassRef = useRef(onStartLiveClass);
  const onEndLiveClassRef = useRef(onEndLiveClass);
  const onLeavePresenceRef = useRef(onLeavePresence);
  const onRejoinPresenceRef = useRef(onRejoinPresence);
  const onSetRecordingStateRef = useRef(onSetRecordingState);
  const onLocalRecordingChangeRef = useRef(onLocalRecordingChange);
  const recordingStateRef = useRef(recordingState);
  const getBoardSnapshotRef = useRef(getBoardSnapshot);
  const recorderRef = useRef<ClassroomRecorder | null>(null);
  const recordingActiveRef = useRef(false);
  const recordingBusyRef = useRef(false);
  const recordingStartTimeRef = useRef(0);
  const lastJoinModeRef = useRef<'viewer' | 'presenter-av' | 'presenter-audio'>('viewer');
  const desiredMicMutedRef = useRef(true);
  const micBusyRef = useRef(false);
  const effectiveCanSpeakRef = useRef(isStaff);
  const effectiveRemovedRef = useRef(false);
  const subjectRef = useRef(subject);
  const courseTitleRef = useRef(courseTitle);
  const userNameRef = useRef(userName);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showShareMenu && !showMoreMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showShareMenu && shareMenuRef.current && !shareMenuRef.current.contains(target)) {
        setShowShareMenu(false);
      }
      if (showMoreMenu && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setShowMoreMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowShareMenu(false);
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showMoreMenu, showShareMenu]);

  useEffect(() => {
    onStartLiveClassRef.current = onStartLiveClass;
    onEndLiveClassRef.current = onEndLiveClass;
    onLeavePresenceRef.current = onLeavePresence;
    onRejoinPresenceRef.current = onRejoinPresence;
    onSetRecordingStateRef.current = onSetRecordingState;
    onLocalRecordingChangeRef.current = onLocalRecordingChange;
    recordingStateRef.current = recordingState;
    getBoardSnapshotRef.current = getBoardSnapshot;
    subjectRef.current = subject;
    courseTitleRef.current = courseTitle;
    userNameRef.current = userName;
  }, [
    courseTitle,
    getBoardSnapshot,
    onEndLiveClass,
    onLeavePresence,
    onLocalRecordingChange,
    onRejoinPresence,
    onSetRecordingState,
    onStartLiveClass,
    recordingState,
    subject,
    userName,
  ]);

  const effectiveCanSpeak = isStaff || (myCanSpeak && !myForceMuted && !forceMutedByTutor);
  const effectiveCanCamera = isStaff || myCanPublishCamera;
  const effectiveRemoved = !isStaff && (myRemoved || removedByTutor);

  useEffect(() => {
    effectiveCanSpeakRef.current = effectiveCanSpeak;
  }, [effectiveCanSpeak]);

  useEffect(() => {
    effectiveRemovedRef.current = effectiveRemoved;
  }, [effectiveRemoved]);

  const syncRemoteTiles = useCallback(() => {
    const byTile = new Map<string, SfuRemoteTile>();
    subscribedRef.current.forEach((meta) => {
      const existing = byTile.get(meta.tileKey);
      const stream = remoteStreamsRef.current.get(meta.tileKey) || null;
      const hasAudio = Boolean(stream?.getAudioTracks().some((t) => t.readyState === 'live'));
      const hasVideo = Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live'));
      if (!existing) {
        byTile.set(meta.tileKey, {
          tileKey: meta.tileKey,
          ownerUid: meta.ownerUid,
          name: meta.ownerName,
          role: meta.ownerRole,
          isScreen: meta.purpose === 'screen',
          isHost: isHostRole(meta.ownerRole),
          stream,
          hasAudio,
          hasVideo,
        });
      } else {
        existing.stream = stream;
        existing.hasAudio = hasAudio;
        existing.hasVideo = hasVideo;
      }
    });
    const list = Array.from(byTile.values());
    list.sort((a, b) => {
      const screenDiff = Number(b.isScreen) - Number(a.isScreen);
      if (screenDiff !== 0) return screenDiff;
      return Number(b.isHost) - Number(a.isHost);
    });
    setRemoteTiles(list);
  }, []);

  const syncLocalPreview = useCallback(() => {
    const screenTrack = publishedRef.current.get('screen')?.track;
    const camTrack = publishedRef.current.get('camera')?.track;
    const videoTrack = screenTrack || camTrack || null;
    if (videoTrack && videoTrack.readyState === 'live') {
      localPreviewStreamRef.current = new MediaStream([videoTrack]);
    } else {
      localPreviewStreamRef.current = null;
    }
    setLocalVideoVersion((v) => v + 1);
  }, []);

  const hasRemoteTiles = remoteTiles.length > 0;
  useEffect(() => {
    const el = localVideoRef.current;
    const stream = localPreviewStreamRef.current;
    if (el) {
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
      if (stream && el.srcObject !== stream) {
        el.srcObject = stream;
        void el.play().catch(() => {});
      } else if (!stream && el.srcObject) {
        el.srcObject = null;
      }
    }
  }, [localVideoVersion, inCall, watchOnly, camOff, sharingScreen, hasRemoteTiles]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (participantTimerRef.current !== null) {
      window.clearInterval(participantTimerRef.current);
      participantTimerRef.current = null;
    }
  }, []);

  const buildRecordingSnapshot = useCallback((): RecordingSourcesSnapshot => {
    const videoSources: RecordingSourcesSnapshot['videoSources'] = [];
    const audioSources: RecordingSourcesSnapshot['audioSources'] = [];

    const localScreen = publishedRef.current.get('screen');
    if (localScreen && localScreen.track.readyState === 'live') {
      videoSources.push({
        key: 'local:screen',
        label: `${userNameRef.current || 'Tutor'} (You)`,
        isScreen: true,
        isHost: isStaff,
        isLocal: true,
        track: localScreen.track,
      });
    }
    const localCam = publishedRef.current.get('camera');
    if (localCam && localCam.track.readyState === 'live') {
      videoSources.push({
        key: 'local:camera',
        label: `${userNameRef.current || 'Tutor'} (You)`,
        isScreen: false,
        isHost: isStaff,
        isLocal: true,
        track: localCam.track,
      });
    }
    const localMic = publishedRef.current.get('mic');
    if (localMic && localMic.track.readyState === 'live') {
      audioSources.push({
        key: 'local:mic',
        track: localMic.track,
        isLocal: true,
      });
    }

    const tileMeta = new Map<string, {name: string; isScreen: boolean; isHost: boolean}>();
    subscribedRef.current.forEach((meta) => {
      if (!tileMeta.has(meta.tileKey)) {
        tileMeta.set(meta.tileKey, {
          name: meta.ownerName,
          isScreen: meta.purpose === 'screen',
          isHost: isHostRole(meta.ownerRole),
        });
      }
    });

    remoteStreamsRef.current.forEach((stream, tileKey) => {
      const meta = tileMeta.get(tileKey);
      stream.getVideoTracks().forEach((track) => {
        if (track.readyState !== 'live') return;
        videoSources.push({
          key: `remote:${tileKey}:v:${track.id}`,
          label: meta?.name || 'Participant',
          isScreen: Boolean(meta?.isScreen),
          isHost: Boolean(meta?.isHost),
          isLocal: false,
          track,
        });
      });
      stream.getAudioTracks().forEach((track) => {
        if (track.readyState !== 'live') return;
        audioSources.push({
          key: `remote:${tileKey}:a:${track.id}`,
          track,
          isLocal: false,
        });
      });
    });

    const board = getBoardSnapshotRef.current?.() || {
      stageMode: 'video',
      canvas: null,
      pdfImageUrl: null,
      pdfWidth: 0,
      pdfHeight: 0,
      boardTitle: '',
      boardPageNumber: 1,
      boardTotalPages: 1,
      boardTheme: 'whiteboard',
    };

    return {
      subject: subjectRef.current,
      courseTitle: courseTitleRef.current,
      videoSources,
      audioSources,
      board,
    };
  }, [isStaff]);

  const stopRecordingInternal = useCallback(async () => {
    if (recordingBusyRef.current) return;
    const recorder = recorderRef.current;
    if (!recorder || !recordingActiveRef.current) return;

    recordingBusyRef.current = true;
    setRecordingBusy(true);
    setRecordingError('');
    try {
      const result = await recorder.stop();
      recordingActiveRef.current = false;
      setRecordingActive(false);
      onLocalRecordingChangeRef.current?.(false);
      setRecordingElapsedMs(0);
      setRecordingNotice('');
      setSavedRecording((prev) => {
        if (prev?.objectUrl) {
          try {
            URL.revokeObjectURL(prev.objectUrl);
          } catch {
            // ignore
          }
        }
        return result;
      });
      if (!result.downloadTriggered) {
        setRecordingError(
          'Recording finished, but automatic download was blocked by the browser. Click Download Recording below.',
        );
      }
      const activeRec = recordingStateRef.current;
      const ownsRecording =
        !activeRec?.isRecording || !activeRec.recordingByUid || activeRec.recordingByUid === userId;
      if (ownsRecording) {
        await onSetRecordingStateRef.current?.({
          isRecording: false,
          recordingByUid: userId,
          recordingByName: userNameRef.current || 'Tutor',
          recordingStartedAt: recordingStartTimeRef.current,
          recordingStoppedAt: Date.now(),
        }).catch((err) => {
          console.error('Could not clear Firestore recording state:', err);
        });
      }
    } catch (err) {
      recordingActiveRef.current = false;
      setRecordingActive(false);
      onLocalRecordingChangeRef.current?.(false);
      setRecordingElapsedMs(0);
      setRecordingError(
        err instanceof Error
          ? err.message
          : 'Could not finalize the recording. Nothing was marked as saved.',
      );
      const activeRec = recordingStateRef.current;
      const ownsRecording =
        !activeRec?.isRecording || !activeRec.recordingByUid || activeRec.recordingByUid === userId;
      if (ownsRecording) {
        await onSetRecordingStateRef.current?.({
          isRecording: false,
          recordingByUid: userId,
          recordingByName: userNameRef.current || 'Tutor',
          recordingStartedAt: recordingStartTimeRef.current,
          recordingStoppedAt: Date.now(),
        }).catch(() => {});
      }
    } finally {
      recorderRef.current = null;
      recordingBusyRef.current = false;
      setRecordingBusy(false);
    }
  }, [userId]);

  const handleOpenRecordConfirm = () => {
    if (!isStaff || !isAuthenticated || recordingBusyRef.current || recordingActiveRef.current) {
      return;
    }
    const activeRec = recordingStateRef.current;
    if (activeRec?.isRecording && activeRec.recordingByUid && activeRec.recordingByUid !== userId) {
      setRecordingError(
        `${activeRec.recordingByName || 'Another host'} is already recording this class. Only one recording can run at a time.`,
      );
      return;
    }
    setRecordingError('');
    setRecordingFormat(detectRecordingFormat());
    setShowRecordConfirm(true);
  };

  const handleConfirmStartRecording = async () => {
    if (!isStaff || !isAuthenticated) {
      setShowRecordConfirm(false);
      setRecordingError('Only authenticated tutors and administrators can record classes.');
      return;
    }
    if (recordingBusyRef.current || recordingActiveRef.current) return;
    const activeRec = recordingStateRef.current;
    if (activeRec?.isRecording && activeRec.recordingByUid && activeRec.recordingByUid !== userId) {
      setShowRecordConfirm(false);
      setRecordingError(
        `${activeRec.recordingByName || 'Another host'} is already recording this class. Only one recording can run at a time.`,
      );
      return;
    }

    const format = detectRecordingFormat();
    setRecordingFormat(format);
    if (!format.supported) {
      setRecordingError(format.reason || 'This device does not support classroom recording.');
      return;
    }

    setShowRecordConfirm(false);
    setRecordingError('');
    setRecordingNotice('');
    setSavedRecording((prev) => {
      if (prev?.objectUrl) {
        try {
          URL.revokeObjectURL(prev.objectUrl);
        } catch {
          // ignore
        }
      }
      return null;
    });

    recordingBusyRef.current = true;
    setRecordingBusy(true);

    const recorder = new ClassroomRecorder({
      getSources: buildRecordingSnapshot,
      onError: (msg) => setRecordingError(msg),
      onDurationWarning: (msg) => setRecordingNotice(msg),
      onUnexpectedStop: (result, errMsg) => {
        recordingActiveRef.current = false;
        recorderRef.current = null;
        setRecordingActive(false);
        onLocalRecordingChangeRef.current?.(false);
        setRecordingElapsedMs(0);
        if (result) {
          setSavedRecording(result);
          if (!result.downloadTriggered) {
            setRecordingError(
              'Recording stopped early and automatic download was blocked. Click Download Recording below.',
            );
          } else {
            setRecordingNotice('Recording stopped early — your file download has started.');
          }
        } else {
          setRecordingError(errMsg || 'Recording stopped unexpectedly with no playable data.');
        }
        const activeRec = recordingStateRef.current;
        const ownsRecording =
          !activeRec?.isRecording || !activeRec.recordingByUid || activeRec.recordingByUid === userId;
        if (ownsRecording) {
          void onSetRecordingStateRef.current?.({
            isRecording: false,
            recordingByUid: userId,
            recordingByName: userNameRef.current || 'Tutor',
            recordingStartedAt: recordingStartTimeRef.current,
            recordingStoppedAt: Date.now(),
          }).catch(() => {});
        }
      },
    });

    try {
      await recorder.start();
      const startedAt = Date.now();
      recordingStartTimeRef.current = startedAt;
      recorderRef.current = recorder;

      if (onSetRecordingStateRef.current) {
        await onSetRecordingStateRef.current({
          isRecording: true,
          recordingByUid: userId,
          recordingByName: userNameRef.current || 'Tutor',
          recordingStartedAt: startedAt,
          recordingStoppedAt: 0,
        });
      }

      recordingActiveRef.current = true;
      setRecordingActive(true);
      onLocalRecordingChangeRef.current?.(true);
      setRecordingElapsedMs(0);
    } catch (err) {
      recorder.destroy();
      recorderRef.current = null;
      recordingActiveRef.current = false;
      setRecordingActive(false);
      onLocalRecordingChangeRef.current?.(false);
      setRecordingError(
        err instanceof Error
          ? err.message
          : 'Could not start recording. Check permissions and browser support.',
      );
    } finally {
      recordingBusyRef.current = false;
      setRecordingBusy(false);
    }
  };

  useEffect(() => {
    registerStopRecordingHandler?.(() => stopRecordingInternal());
    return () => {
      registerStopRecordingHandler?.(null);
    };
  }, [registerStopRecordingHandler, stopRecordingInternal]);

  useEffect(() => {
    if (!recordingActive) return;
    const id = window.setInterval(() => {
      setRecordingElapsedMs(Math.max(0, Date.now() - recordingStartTimeRef.current));
    }, 1000);
    return () => window.clearInterval(id);
  }, [recordingActive]);

  useEffect(() => {
    if (recordingActive && recorderRef.current) {
      recorderRef.current.syncSources();
    }
  }, [camOff, hasPublishedCam, hasPublishedMic, micMuted, recordingActive, remoteTiles, sharingScreen]);

  const closePeerAndTracks = useCallback(
    async (notifyWorkerLeave: boolean, markEnded = false) => {
      if (notifyWorkerLeave && recordingActiveRef.current && recorderRef.current) {
        await stopRecordingInternal().catch(() => {});
      }
      stopPolling();
      const activeSessionId = sessionIdRef.current;
      inCallRef.current = false;
      sessionIdRef.current = '';
      setInCall(false);
      setWatchOnly(true);
      setSessionId('');
      setSharingScreen(false);
      setHasPublishedMic(false);
      setHasPublishedCam(false);
      setMicBusy(false);
      micBusyRef.current = false;
      if (notifyWorkerLeave) {
        desiredMicMutedRef.current = true;
      }
      setMicMuted(true);
      setCamOff(true);
      setConnState('closed');
      setIceState('closed');

      const pubEntries = Array.from(publishedRef.current.values());
      const midsToClose = pubEntries.map((p) => p.mid).filter(Boolean);
      pubEntries.forEach((p) => {
        try {
          p.track.onended = null;
          p.track.enabled = false;
          p.track.stop();
        } catch {
          // ignore
        }
      });
      publishedRef.current.clear();

      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      localPreviewStreamRef.current = null;

      subscribedRef.current.clear();
      midToSubRef.current.clear();
      remoteStreamsRef.current.clear();
      failedSubRetryAtRef.current.clear();
      setRemoteTiles([]);

      const pc = pcRef.current;
      pcRef.current = null;
      if (pc) {
        pc.getSenders().forEach((sender) => {
          if (sender.track) {
            try {
              sender.track.onended = null;
              sender.track.enabled = false;
              sender.track.stop();
            } catch {
              // ignore
            }
          }
        });
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      }

      if (activeSessionId) {
        queueRef.current.clear(activeSessionId);
      }

      if (notifyWorkerLeave && isAuthenticated) {
        if (activeSessionId && midsToClose.length > 0 && !backendMissingRef.current) {
          await closeSfuTracks(roomId, {
            sessionId: activeSessionId,
            mids: midsToClose,
            force: true,
          }).catch(() => {});
        }
        await leaveSfuRoom(roomId);
        if (!effectiveRemovedRef.current) {
          onLeavePresenceRef.current?.();
        }
      }

      if (markEnded) {
        await Promise.resolve(onEndLiveClassRef.current?.()).catch(() => {});
        setEndedNotice('Live class ended.');
      }
    },
    [isAuthenticated, roomId, stopPolling, stopRecordingInternal],
  );

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof SfuApiError) {
      if (err.code === 'SFU_ENDPOINT_MISSING') {
        backendMissingRef.current = true;
        setBackendMissing(true);
        setCanRetrySfu(true);
        stopPolling();
        setErrorMsg(err.message);
        return;
      }
      if (err.code === 'MISSING_WORKER_URL') {
        setCanRetrySfu(false);
        stopPolling();
        setErrorMsg(err.message);
        return;
      }
      if (
        err.status === 401 ||
        err.status === 403 ||
        err.code === 'NOT_SIGNED_IN' ||
        err.code === 'FORBIDDEN' ||
        err.code === 'REMOVED'
      ) {
        setCanRetrySfu(false);
        setErrorMsg(err.message);
        return;
      }
      if (err.code === 'NETWORK_ERROR' || err.status === 503 || err.status >= 500) {
        stopPolling();
        setCanRetrySfu(true);
        setErrorMsg(err.message);
        return;
      }
      setCanRetrySfu(Boolean(workerUrl));
      setErrorMsg(err.message);
      return;
    }
    setCanRetrySfu(Boolean(workerUrl));
    setErrorMsg(err instanceof Error ? err.message : fallback);
  }, [stopPolling, workerUrl]);

  const unpublishPurpose = useCallback(
    async (purpose: SfuTrackPurpose) => {
      const existing = publishedRef.current.get(purpose);
      if (!existing) return;
      publishedRef.current.delete(purpose);
      try {
        existing.track.onended = null;
        existing.track.enabled = false;
        existing.track.stop();
      } catch {
        // ignore
      }
      if (purpose === 'mic') {
        desiredMicMutedRef.current = true;
        pcRef.current?.getSenders().forEach((sender) => {
          if (sender.track && sender.track.kind === 'audio') {
            sender.track.enabled = false;
          }
        });
        setHasPublishedMic(false);
        setMicMuted(true);
      } else if (purpose === 'camera') {
        setHasPublishedCam(false);
        setCamOff(true);
      } else if (purpose === 'screen') {
        setSharingScreen(false);
        screenStreamRef.current?.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      syncLocalPreview();

      const activeSid = sessionIdRef.current;
      if (activeSid && existing.mid && !backendMissingRef.current) {
        await queueRef.current
          .run(activeSid, async () => {
            if (sessionIdRef.current !== activeSid) return;
            await closeSfuTracks(roomId, {
              sessionId: activeSid,
              mids: [existing.mid],
              force: true,
            });
          })
          .catch(() => {});
      }
      try {
        existing.transceiver.stop();
      } catch {
        // ignore
      }
    },
    [roomId, syncLocalPreview],
  );

  const publishLocalTrackList = useCallback(
    async (
      items: Array<{purpose: SfuTrackPurpose; kind: SfuTrackKind; track: MediaStreamTrack}>,
    ): Promise<boolean> => {
      const pc = pcRef.current;
      const activeSid = sessionIdRef.current;
      if (!pc || !activeSid || items.length === 0) return false;

      return queueRef.current.run(activeSid, async () => {
        if (!inCallRef.current || pcRef.current !== pc || sessionIdRef.current !== activeSid) {
          return false;
        }
        const prepared: Array<{
          purpose: SfuTrackPurpose;
          kind: SfuTrackKind;
          track: MediaStreamTrack;
          trackName: string;
          transceiver: RTCRtpTransceiver;
        }> = [];

        for (const item of items) {
          const previous = publishedRef.current.get(item.purpose);
          if (previous) {
            publishedRef.current.delete(item.purpose);
            try {
              previous.track.onended = null;
              previous.track.enabled = false;
              previous.track.stop();
            } catch {
              // ignore
            }
            if (previous.mid && !backendMissingRef.current) {
              await closeSfuTracks(roomId, {
                sessionId: activeSid,
                mids: [previous.mid],
                force: true,
              }).catch(() => {});
            }
            try {
              previous.transceiver.stop();
            } catch {
              // ignore
            }
            if (!inCallRef.current || pcRef.current !== pc || sessionIdRef.current !== activeSid) {
              try {
                item.track.onended = null;
                item.track.enabled = false;
                item.track.stop();
              } catch {
                // ignore
              }
              prepared.forEach((p) => {
                try {
                  p.track.onended = null;
                  p.track.enabled = false;
                  p.track.stop();
                  p.transceiver.stop();
                } catch {
                  // ignore
                }
              });
              return false;
            }
          }
          if (item.purpose === 'mic') {
            const shouldEnable = !desiredMicMutedRef.current && effectiveCanSpeakRef.current;
            item.track.enabled = shouldEnable;
          }
          const trackName = makeTrackName(item.purpose, userId);
          const transceiver = pc.addTransceiver(item.track, {direction: 'sendonly'});
          prepared.push({...item, trackName, transceiver});
        }

        const isStillCurrent = () =>
          inCallRef.current && pcRef.current === pc && sessionIdRef.current === activeSid;

        const disposePrepared = () => {
          prepared.forEach((p) => {
            try {
              p.track.onended = null;
              p.track.enabled = false;
              p.track.stop();
              p.transceiver.stop();
            } catch {
              // ignore
            }
          });
        };

        const offer = await pc.createOffer();
        if (!isStillCurrent()) {
          disposePrepared();
          return false;
        }
        await pc.setLocalDescription(offer);
        await waitForLocalIceGathering(pc, 3500);
        if (!isStillCurrent()) {
          disposePrepared();
          return false;
        }

        const localSdp = pc.localDescription?.sdp || offer.sdp || '';
        const tracksPayload = prepared.map((p) => ({
          mid: p.transceiver.mid || '',
          kind: p.kind,
          purpose: p.purpose,
          trackName: p.trackName,
        }));

        if (tracksPayload.some((t) => !t.mid)) {
          disposePrepared();
          throw new Error('Browser did not assign media transceiver IDs for SFU publishing.');
        }

        const res = await publishSfuTracks(roomId, {
          sessionId: activeSid,
          sessionDescription: {type: 'offer', sdp: localSdp},
          tracks: tracksPayload,
        });

        if (!isStillCurrent()) {
          disposePrepared();
          return false;
        }

        if (res.sessionDescription?.type === 'answer') {
          await pc.setRemoteDescription(res.sessionDescription);
        }

        if (res.requiresImmediateRenegotiation && res.sessionDescription?.type === 'offer') {
          await pc.setRemoteDescription(res.sessionDescription);
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          await waitForLocalIceGathering(pc, 2500);
          if (!isStillCurrent()) {
            disposePrepared();
            return false;
          }
          await renegotiateSfuSession(roomId, {
            sessionId: activeSid,
            sessionDescription: {
              type: 'answer',
              sdp: pc.localDescription?.sdp || ans.sdp || '',
            },
          });
        }

        if (!isStillCurrent()) {
          disposePrepared();
          return false;
        }

        const succeededNames = new Set(
          res.succeededTracks.map((t) => t.trackName).filter(Boolean),
        );
        const failedDescriptions: string[] = [];

        for (const p of prepared) {
          const failure = res.failedTracks.find((f) => f.trackName === p.trackName);
          if (failure || !succeededNames.has(p.trackName)) {
            try {
              p.track.onended = null;
              p.track.enabled = false;
              p.track.stop();
              p.transceiver.stop();
            } catch {
              // ignore
            }
            const reason =
              failure?.errorDescription || failure?.errorCode || 'not confirmed by SFU';
            failedDescriptions.push(`${p.purpose}: ${reason}`);
            continue;
          }
          const serverMid =
            res.succeededTracks.find((t) => t.trackName === p.trackName)?.mid ||
            p.transceiver.mid ||
            '';
          publishedRef.current.set(p.purpose, {
            purpose: p.purpose,
            kind: p.kind,
            mid: serverMid,
            trackName: p.trackName,
            track: p.track,
            transceiver: p.transceiver,
          });
          if (p.purpose === 'mic') {
            const shouldEnable =
              !desiredMicMutedRef.current &&
              effectiveCanSpeakRef.current &&
              p.track.readyState === 'live';
            p.track.enabled = shouldEnable;
            if (p.transceiver.sender.track) {
              p.transceiver.sender.track.enabled = shouldEnable;
            }
            p.track.onended = () => {
              if (publishedRef.current.get('mic')?.track === p.track) {
                publishedRef.current.delete('mic');
                desiredMicMutedRef.current = true;
                setHasPublishedMic(false);
                setMicMuted(true);
              }
            };
            setHasPublishedMic(true);
            setMicMuted(!shouldEnable);
          } else if (p.purpose === 'camera') {
            setHasPublishedCam(true);
            setCamOff(!p.track.enabled);
          } else if (p.purpose === 'screen') {
            setSharingScreen(true);
          }
        }

        if (typeof res.trackVersion === 'number') {
          trackVersionRef.current = Math.max(trackVersionRef.current, res.trackVersion);
          setTrackVersion(trackVersionRef.current);
        }

        if (failedDescriptions.length > 0) {
          console.warn('SFU track publish failed:', failedDescriptions);
          setPartialNotice(
            'Your microphone or camera could not connect right now. Check browser permissions and try again.',
          );
        } else {
          setPartialNotice('');
        }

        syncLocalPreview();
        const okCount = prepared.length - failedDescriptions.length;
        if (okCount > 0) {
          setWatchOnly(false);
        }
        return okCount > 0;
      });
    },
    [roomId, syncLocalPreview, userId],
  );

  const reconcileSubscriptions = useCallback(
    async (tracks: SfuPublishedTrack[]) => {
      const pc = pcRef.current;
      const activeSid = sessionIdRef.current;
      if (!pc || !activeSid || !inCallRef.current) return;

      const remoteOnly = tracks.filter((t) => t.ownerUid !== userId);
      const activeKeys = new Set(remoteOnly.map((t) => `${t.sessionId}:${t.trackName}`));

      const removedEntries: SubscribedRemoteMeta[] = [];
      subscribedRef.current.forEach((meta, key) => {
        if (!activeKeys.has(key)) {
          removedEntries.push(meta);
        }
      });

      const now = Date.now();
      const missingTracks = remoteOnly.filter((t) => {
        const key = `${t.sessionId}:${t.trackName}`;
        if (subscribedRef.current.has(key)) return false;
        const retryAt = failedSubRetryAtRef.current.get(key) || 0;
        return now >= retryAt;
      });

      if (removedEntries.length === 0 && missingTracks.length === 0) return;

      await queueRef.current.run(activeSid, async () => {
        if (!inCallRef.current || pcRef.current !== pc || sessionIdRef.current !== activeSid) {
          return;
        }

        if (removedEntries.length > 0) {
          const mids = removedEntries.map((m) => m.mid).filter(Boolean);
          if (mids.length > 0) {
            await closeSfuTracks(roomId, {
              sessionId: activeSid,
              mids,
              force: true,
            }).catch(() => {});
          }
          for (const entry of removedEntries) {
            subscribedRef.current.delete(entry.key);
            if (entry.mid) midToSubRef.current.delete(entry.mid);
          }
          const activeTileKeys = new Set<string>();
          subscribedRef.current.forEach((m) => activeTileKeys.add(m.tileKey));
          for (const entry of removedEntries) {
            if (!activeTileKeys.has(entry.tileKey)) {
              remoteStreamsRef.current.delete(entry.tileKey);
              continue;
            }
            const stream = remoteStreamsRef.current.get(entry.tileKey);
            if (stream) {
              stream.getTracks().forEach((tr) => {
                if (tr.kind === entry.kind) {
                  stream.removeTrack(tr);
                }
              });
              if (stream.getTracks().length === 0) {
                remoteStreamsRef.current.delete(entry.tileKey);
              }
            }
          }
          syncRemoteTiles();
        }

        if (missingTracks.length === 0) return;

        const batches: SfuPublishedTrack[][] = [];
        for (let i = 0; i < missingTracks.length; i += 64) {
          batches.push(missingTracks.slice(i, i + 64));
        }

        for (const batch of batches) {
          const res = await subscribeSfuTracks(roomId, {
            sessionId: activeSid,
            tracks: batch.map((t) => ({sessionId: t.sessionId, trackName: t.trackName})),
          });

          const partialErrors: string[] = [];
          for (const fail of res.failedTracks) {
            const key = `${fail.sessionId || ''}:${fail.trackName || ''}`;
            failedSubRetryAtRef.current.set(key, Date.now() + 8000);
            partialErrors.push(
              `${fail.trackName || 'track'}: ${fail.errorDescription || fail.errorCode || 'failed'}`,
            );
          }

          for (const ok of res.succeededTracks) {
            const src = batch.find(
              (b) => b.trackName === ok.trackName && (!ok.sessionId || b.sessionId === ok.sessionId),
            );
            if (!src) continue;
            const key = `${src.sessionId}:${src.trackName}`;
            const tileKey = src.purpose === 'screen' ? `${src.ownerUid}:screen` : src.ownerUid;
            const meta: SubscribedRemoteMeta = {
              key,
              tileKey,
              ownerUid: src.ownerUid,
              ownerName: src.ownerName,
              ownerRole: src.ownerRole,
              sessionId: src.sessionId,
              trackName: src.trackName,
              mid: ok.mid || '',
              kind: src.kind,
              purpose: src.purpose,
            };
            subscribedRef.current.set(key, meta);
            if (meta.mid) {
              midToSubRef.current.set(meta.mid, meta);
            }
            failedSubRetryAtRef.current.delete(key);
          }

          if (res.sessionDescription?.type === 'offer') {
            await pc.setRemoteDescription(res.sessionDescription);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await waitForLocalIceGathering(pc, 2500);
            await renegotiateSfuSession(roomId, {
              sessionId: activeSid,
              sessionDescription: {
                type: 'answer',
                sdp: pc.localDescription?.sdp || answer.sdp || '',
              },
            });
          } else if (res.requiresImmediateRenegotiation) {
            partialErrors.push('SFU requested renegotiation without an offer SDP.');
          }

          if (partialErrors.length > 0) {
            console.warn('SFU track subscribe retry:', partialErrors);
            const hasInitializing = partialErrors.some((msg) =>
              /track not found|initializing|not active/i.test(msg),
            );
            setPartialNotice(
              hasInitializing
                ? "A participant's audio or video stream is still connecting. Retrying automatically..."
                : 'Some classroom audio or video streams are reconnecting. Retrying automatically...',
            );
          } else {
            setPartialNotice('');
          }
          syncRemoteTiles();
        }
      });
    },
    [roomId, syncRemoteTiles, userId],
  );

  const pollTracksNow = useCallback(async () => {
    if (!inCallRef.current || backendMissingRef.current) return;
    try {
      const res = await fetchSfuPublishedTracks(roomId);
      trackVersionRef.current = res.trackVersion;
      setTrackVersion(res.trackVersion);
      setRemoteTracksList(res.tracks);
      await reconcileSubscriptions(res.tracks);
    } catch (err) {
      if (err instanceof SfuApiError && err.code === 'SFU_ENDPOINT_MISSING') {
        handleApiError(err, 'SFU track endpoint is not deployed yet.');
      }
    }
  }, [handleApiError, reconcileSubscriptions, roomId]);

  const pollParticipantsNow = useCallback(async () => {
    if (!inCallRef.current || backendMissingRef.current) return;
    try {
      const list = await fetchSfuParticipants(roomId);
      setSfuParticipants(list);
      const me = list.find((p) => p.uid === userId);
      if (me && !isStaff) {
        setMyCanSpeak(Boolean(me.canSpeak));
        setMyCanPublishCamera(Boolean(me.canPublishCamera));
        setMyForceMuted(Boolean(me.forceMuted));
        setMyRemoved(Boolean(me.removed));
      }
    } catch {
      // Non-fatal transient poll error
    }
  }, [isStaff, roomId, userId]);

  const startPolling = useCallback(() => {
    stopPolling();
    pollTimerRef.current = window.setInterval(() => {
      void pollTracksNow();
    }, POLL_INTERVAL_MS);
    participantTimerRef.current = window.setInterval(() => {
      void pollParticipantsNow();
    }, PARTICIPANT_POLL_MS);
  }, [pollParticipantsNow, pollTracksNow, stopPolling]);

  const setupPeerConnection = useCallback(() => {
    const old = pcRef.current;
    if (old) {
      old.ontrack = null;
      old.onconnectionstatechange = null;
      old.oniceconnectionstatechange = null;
      old.close();
    }
    const pc = new RTCPeerConnection(SFU_RTC_CONFIG);
    pc.onconnectionstatechange = () => {
      if (pcRef.current === pc) {
        setConnState(pc.connectionState);
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (pcRef.current === pc) {
        setIceState(pc.iceConnectionState);
      }
    };
    pc.ontrack = (event) => {
      const mid = event.transceiver?.mid || '';
      const meta = mid ? midToSubRef.current.get(mid) : undefined;
      if (!meta) return;
      let stream = remoteStreamsRef.current.get(meta.tileKey);
      if (!stream) {
        stream = new MediaStream();
      }
      if (!stream.getTracks().some((t) => t.id === event.track.id)) {
        stream.addTrack(event.track);
      }
      const cloneAndSync = () => {
        if (!remoteStreamsRef.current.has(meta.tileKey)) return;
        const fresh = new MediaStream(stream!.getTracks());
        remoteStreamsRef.current.set(meta.tileKey, fresh);
        syncRemoteTiles();
      };
      event.track.onunmute = cloneAndSync;
      event.track.onmute = cloneAndSync;
      event.track.onended = cloneAndSync;
      remoteStreamsRef.current.set(meta.tileKey, new MediaStream(stream.getTracks()));
      syncRemoteTiles();
    };
    pcRef.current = pc;
    setConnState(pc.connectionState);
    setIceState(pc.iceConnectionState);
    return pc;
  }, [syncRemoteTiles]);

  const connectSfuCore = useCallback(async (): Promise<string> => {
    if (!workerUrl) {
      throw new SfuApiError(
        'VITE_SFU_WORKER_URL is not configured for live classroom video.',
        0,
        'MISSING_WORKER_URL',
        '',
      );
    }
    if (isStaff) {
      await registerSfuRoom(roomId, {subject, courseTitle}).catch(() => {
        // Non-fatal if room is already registered in Firestore sessions
      });
    }
    const joinRes = await joinSfuRoom(roomId, {subject, courseTitle});
    if (!isStaff) {
      setMyCanSpeak(Boolean(joinRes.canSpeak));
      setMyCanPublishCamera(Boolean(joinRes.canPublishCamera));
      setMyForceMuted(Boolean(joinRes.forceMuted));
      setMyRemoved(Boolean(joinRes.removed));
      if (joinRes.removed) {
        throw new SfuApiError(
          'You were removed from this live classroom by the tutor.',
          403,
          'REMOVED',
          '/join',
        );
      }
    }

    const sessionRes = await createSfuSession(roomId);
    setupPeerConnection();
    sessionIdRef.current = sessionRes.sessionId;
    setSessionId(sessionRes.sessionId);
    inCallRef.current = true;
    setInCall(true);
    setBackendMissing(false);
    backendMissingRef.current = false;
    if (!effectiveRemovedRef.current) {
      onRejoinPresenceRef.current?.();
    }
    return sessionRes.sessionId;
  }, [courseTitle, isStaff, roomId, setupPeerConnection, subject, workerUrl]);

  // Student default entry (muted & camera off, zero mic/camera permissions needed)
  const handleJoinViewer = async () => {
    lastJoinModeRef.current = 'viewer';
    setErrorMsg('');
    setPartialNotice('');
    setEndedNotice('');
    setBackendMissing(false);
    backendMissingRef.current = false;
    setCanRetrySfu(false);
    if (!isAuthenticated) {
      setErrorMsg('Please sign in through the portal to join the live classroom.');
      return;
    }
    if (effectiveRemoved) {
      setErrorMsg('You were removed from this live lesson by the tutor.');
      return;
    }
    setJoining(true);
    try {
      desiredMicMutedRef.current = true;
      await connectSfuCore();
      setWatchOnly(true);
      setMicMuted(true);
      setCamOff(true);
      setSpeakerMuted(false);
      await Promise.allSettled([pollTracksNow(), pollParticipantsNow()]);
      startPolling();
    } catch (err) {
      handleApiError(err, 'Could not connect to SFU classroom.');
      await closePeerAndTracks(false, false);
    } finally {
      setJoining(false);
    }
  };

  // Tutor / Admin presenter start
  const handleStartPresenter = async (
    voiceOnly: boolean,
    options?: {startMicMuted?: boolean},
  ) => {
    if (!isStaff) return;
    const startMicMuted = Boolean(options?.startMicMuted);
    lastJoinModeRef.current = voiceOnly ? 'presenter-audio' : 'presenter-av';
    desiredMicMutedRef.current = startMicMuted;
    setMicMuted(startMicMuted);
    setErrorMsg('');
    setPartialNotice('');
    setEndedNotice('');
    setBackendMissing(false);
    backendMissingRef.current = false;
    setCanRetrySfu(false);
    if (!isAuthenticated) {
      setErrorMsg('Please sign in through the portal to start a live broadcast.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Camera/microphone is not supported in this browser. Open in Chrome or Safari.');
      return;
    }
    setJoining(true);
    micBusyRef.current = true;
    setMicBusy(true);
    let localStream: MediaStream | null = null;
    try {
      localStream = await acquireMedia({
        audio: {echoCancellation: true, noiseSuppression: true},
        video: voiceOnly
          ? false
          : {facingMode, width: {ideal: 640}, height: {ideal: 480}},
      });
      const audioTrack = localStream.getAudioTracks()[0];
      const videoTrack = localStream.getVideoTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !desiredMicMutedRef.current;
      }
      await connectSfuCore();
      const tracksToPublish: Array<{
        purpose: SfuTrackPurpose;
        kind: SfuTrackKind;
        track: MediaStreamTrack;
      }> = [];
      if (audioTrack) tracksToPublish.push({purpose: 'mic', kind: 'audio', track: audioTrack});
      if (videoTrack) tracksToPublish.push({purpose: 'camera', kind: 'video', track: videoTrack});

      const ok = await publishLocalTrackList(tracksToPublish);
      if (ok) {
        setWatchOnly(false);
        void Promise.resolve(onStartLiveClassRef.current?.()).catch(() => {});
      }
      await Promise.allSettled([pollTracksNow(), pollParticipantsNow()]);
      startPolling();
    } catch (err) {
      localStream?.getTracks().forEach((t) => t.stop());
      handleApiError(err, 'Could not start SFU broadcast.');
      await closePeerAndTracks(false, false);
    } finally {
      micBusyRef.current = false;
      setMicBusy(false);
      setJoining(false);
    }
  };

  const handleRetrySfu = async () => {
    if (joining) return;
    const preserveMicMuted = desiredMicMutedRef.current;
    setErrorMsg('');
    setPartialNotice('');
    setEndedNotice('');
    setBackendMissing(false);
    backendMissingRef.current = false;
    setCanRetrySfu(false);
    if (inCallRef.current) {
      await closePeerAndTracks(false, false);
    }
    if (isStaff && lastJoinModeRef.current === 'presenter-av') {
      await handleStartPresenter(false, {startMicMuted: preserveMicMuted});
      return;
    }
    if (isStaff && lastJoinModeRef.current === 'presenter-audio') {
      await handleStartPresenter(true, {startMicMuted: preserveMicMuted});
      return;
    }
    await handleJoinViewer();
  };

  const handleToggleMic = async () => {
    if (micBusyRef.current || joining) return;
    if (!effectiveCanSpeakRef.current) {
      desiredMicMutedRef.current = true;
      pcRef.current?.getSenders().forEach((sender) => {
        if (sender.track && sender.track.kind === 'audio') {
          sender.track.enabled = false;
        }
      });
      setMicMuted(true);
      setErrorMsg('Raise your hand and wait for the tutor to grant microphone permission.');
      return;
    }
    setErrorMsg('');
    const existing = publishedRef.current.get('mic');
    if (existing && existing.track.readyState === 'live') {
      const nextMuted = !desiredMicMutedRef.current;
      desiredMicMutedRef.current = nextMuted;
      if (nextMuted) {
        existing.track.enabled = false;
        if (existing.transceiver.sender.track) {
          existing.transceiver.sender.track.enabled = false;
        }
        pcRef.current?.getSenders().forEach((sender) => {
          if (sender.track && sender.track.kind === 'audio') {
            sender.track.enabled = false;
          }
        });
        setMicMuted(true);
      } else {
        existing.track.enabled = true;
        if (existing.transceiver.sender.track !== existing.track) {
          await existing.transceiver.sender.replaceTrack(existing.track).catch(() => {});
        }
        if (existing.transceiver.sender.track) {
          existing.transceiver.sender.track.enabled = true;
        }
        setMicMuted(false);
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Microphone is not supported in this browser.');
      return;
    }
    micBusyRef.current = true;
    setMicBusy(true);
    desiredMicMutedRef.current = false;
    let audioTrack: MediaStreamTrack | undefined;
    try {
      const stream = await acquireMedia({
        audio: {echoCancellation: true, noiseSuppression: true},
        video: false,
      });
      audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) {
        desiredMicMutedRef.current = true;
        setMicMuted(true);
        return;
      }
      if (!effectiveCanSpeakRef.current || !inCallRef.current || desiredMicMutedRef.current) {
        audioTrack.enabled = false;
        audioTrack.stop();
        desiredMicMutedRef.current = true;
        setMicMuted(true);
        if (!effectiveCanSpeakRef.current) {
          setErrorMsg('Raise your hand and wait for the tutor to grant microphone permission.');
        }
        return;
      }
      const ok = await publishLocalTrackList([{purpose: 'mic', kind: 'audio', track: audioTrack}]);
      if (!ok) {
        if (publishedRef.current.get('mic')?.track !== audioTrack) {
          try {
            audioTrack.onended = null;
            audioTrack.enabled = false;
            audioTrack.stop();
          } catch {
            // ignore
          }
        }
        desiredMicMutedRef.current = true;
        setMicMuted(true);
      }
    } catch (err) {
      if (audioTrack) {
        try {
          audioTrack.enabled = false;
          audioTrack.stop();
        } catch {
          // ignore
        }
      }
      desiredMicMutedRef.current = true;
      setMicMuted(true);
      handleApiError(err, 'Could not enable microphone.');
    } finally {
      micBusyRef.current = false;
      setMicBusy(false);
    }
  };

  const handleToggleCam = async () => {
    if (!effectiveCanCamera) {
      setErrorMsg('Camera permission has not been granted by the tutor.');
      return;
    }
    setErrorMsg('');
    const existing = publishedRef.current.get('camera');
    if (existing && existing.track.readyState === 'live') {
      const nextOff = !camOff;
      existing.track.enabled = !nextOff;
      setCamOff(nextOff);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Camera is not supported in this browser.');
      return;
    }
    try {
      const stream = await acquireMedia({
        audio: false,
        video: {facingMode, width: {ideal: 640}, height: {ideal: 480}},
      });
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) return;
      await publishLocalTrackList([{purpose: 'camera', kind: 'video', track: videoTrack}]);
    } catch (err) {
      handleApiError(err, 'Could not enable camera.');
    }
  };

  const handleFlipCamera = async () => {
    const existing = publishedRef.current.get('camera');
    if (!existing || sharingScreen) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const stream = await acquireMedia({
        audio: false,
        video: {facingMode: nextFacing, width: {ideal: 640}, height: {ideal: 480}},
      });
      const newTrack = stream.getVideoTracks()[0];
      if (!newTrack) return;
      await existing.transceiver.sender.replaceTrack(newTrack);
      existing.track.stop();
      existing.track = newTrack;
      setFacingMode(nextFacing);
      syncLocalPreview();
    } catch {
      setErrorMsg('Could not switch camera on this device.');
    }
  };

  const handleToggleScreenShare = async () => {
    if (!isStaff) return;
    setErrorMsg('');
    if (sharingScreen) {
      await unpublishPurpose('screen');
      return;
    }
    if (!navigator.mediaDevices || !('getDisplayMedia' in navigator.mediaDevices)) {
      setErrorMsg('Screen sharing works on desktop browsers. On phones, use Flip Camera.');
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({video: true});
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;
      screenStreamRef.current = screenStream;
      screenTrack.onended = () => {
        void unpublishPurpose('screen');
      };
      await publishLocalTrackList([{purpose: 'screen', kind: 'video', track: screenTrack}]);
    } catch {
      // User canceled picker
    }
  };

  const handleReconnect = async () => {
    if (!inCallRef.current) return;
    setErrorMsg('');
    setPartialNotice('');
    const preserveMicMuted = desiredMicMutedRef.current || !effectiveCanSpeakRef.current;
    const hadMicTrack = hasPublishedMic;
    const hadCam = hasPublishedCam && !camOff && effectiveCanCamera;
    await closePeerAndTracks(false, false);
    if (isStaff && (hadMicTrack || hadCam)) {
      await handleStartPresenter(!hadCam, {startMicMuted: preserveMicMuted});
    } else {
      await handleJoinViewer();
    }
  };

  // Enforce server-authoritative permission revokes & removal immediately
  useEffect(() => {
    if (isStaff || !inCallRef.current) return;
    if (effectiveRemoved) {
      void closePeerAndTracks(true, false).then(() => {
        setEndedNotice('You were removed from this live lesson by the tutor.');
      });
      return;
    }
    if (!myCanSpeak || myForceMuted || forceMutedByTutor) {
      desiredMicMutedRef.current = true;
      pcRef.current?.getSenders().forEach((sender) => {
        if (sender.track && sender.track.kind === 'audio') {
          sender.track.enabled = false;
        }
      });
      if (publishedRef.current.has('mic')) {
        void unpublishPurpose('mic');
        setErrorMsg('Your microphone was muted by the tutor.');
      } else {
        setMicMuted(true);
      }
    }
    if (!myCanPublishCamera && publishedRef.current.has('camera')) {
      void unpublishPurpose('camera');
      setErrorMsg('Your camera permission was revoked by the tutor.');
    }
  }, [
    closePeerAndTracks,
    effectiveRemoved,
    forceMutedByTutor,
    isStaff,
    myCanPublishCamera,
    myCanSpeak,
    myForceMuted,
    unpublishPurpose,
  ]);

  // Also keep Firestore speaking permission hint in sync visually
  useEffect(() => {
    if (!isStaff && !myCanSpeak && canSpeakByTutor && !forceMutedByTutor) {
      void pollParticipantsNow();
    }
  }, [canSpeakByTutor, forceMutedByTutor, isStaff, myCanSpeak, pollParticipantsNow]);

  useEffect(() => {
    const handleUnload = (event: BeforeUnloadEvent) => {
      if (recordingActiveRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
      if (inCallRef.current && isAuthenticated) {
        leaveSfuRoomBeacon(roomId);
      }
    };
    const handlePageHide = () => {
      if (inCallRef.current && isAuthenticated) {
        leaveSfuRoomBeacon(roomId);
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleUnload);
      if (recordingActiveRef.current) {
        recordingActiveRef.current = false;
        onLocalRecordingChangeRef.current?.(false);
        const activeRec = recordingStateRef.current;
        const ownsRecording =
          !activeRec?.isRecording || !activeRec.recordingByUid || activeRec.recordingByUid === userId;
        if (ownsRecording) {
          void onSetRecordingStateRef.current?.({
            isRecording: false,
            recordingByUid: userId,
            recordingByName: userNameRef.current || 'Tutor',
            recordingStartedAt: recordingStartTimeRef.current,
            recordingStoppedAt: Date.now(),
          }).catch(() => {});
        }
      }
      if (recorderRef.current) {
        recorderRef.current.destroy();
        recorderRef.current = null;
      }
      void closePeerAndTracks(true, false);
    };
  }, [closePeerAndTracks, isAuthenticated, roomId, userId]);

  const tutorIsBroadcasting = remoteTracksList.some(
    (t) => t.ownerUid !== userId && isHostRole(t.ownerRole),
  );
  const connectedCount =
    connState === 'connected' ? Math.max(remoteTiles.length, isStaff && !watchOnly ? 1 : 0) : 0;
  const connectingCount =
    inCall && (connState === 'connecting' || connState === 'new' || iceState === 'checking') ? 1 : 0;
  const failedCount = inCall && (connState === 'failed' || iceState === 'failed') ? 1 : 0;

  useEffect(() => {
    onCallStateChange?.({
      inCall,
      watchOnly,
      micMuted,
      speakerMuted,
      hasLiveBroadcaster: tutorIsBroadcasting || (isStaff && (hasPublishedMic || hasPublishedCam)),
      connectedCount,
      connectingCount,
      failedCount,
      usingRelay: false,
    });
  }, [
    connectedCount,
    connectingCount,
    failedCount,
    hasPublishedCam,
    hasPublishedMic,
    inCall,
    isStaff,
    micMuted,
    onCallStateChange,
    speakerMuted,
    tutorIsBroadcasting,
    watchOnly,
  ]);

  const handleTutorSpeakToggle = async (targetUid: string, allow: boolean) => {
    setBusyModerationUid(targetUid);
    setErrorMsg('');
    try {
      if (allow) {
        await Promise.resolve(onAllowSpeak?.(targetUid, true));
      } else {
        await Promise.resolve(onMuteParticipant?.(targetUid));
      }
      await Promise.allSettled([pollParticipantsNow(), pollTracksNow()]);
    } catch (err) {
      handleApiError(err, 'Could not update speaking permission.');
    } finally {
      setBusyModerationUid(null);
    }
  };

  const handleTutorCameraToggle = async (targetUid: string, allowCamera: boolean) => {
    setBusyModerationUid(targetUid);
    setErrorMsg('');
    try {
      await Promise.resolve(onAllowCamera?.(targetUid, allowCamera));
      await Promise.allSettled([pollParticipantsNow(), pollTracksNow()]);
    } catch (err) {
      handleApiError(err, 'Could not update camera permission.');
    } finally {
      setBusyModerationUid(null);
    }
  };

  const handleTutorRemove = async (targetUid: string) => {
    setBusyModerationUid(targetUid);
    setErrorMsg('');
    try {
      setSfuParticipants((prev) => prev.filter((p) => p.uid !== targetUid));
      await Promise.resolve(onRemoveParticipant?.(targetUid));
      await Promise.allSettled([pollParticipantsNow(), pollTracksNow()]);
    } catch (err) {
      handleApiError(err, 'Could not remove participant.');
    } finally {
      setBusyModerationUid(null);
    }
  };

  const mergedParticipants = React.useMemo(() => {
    const now = Date.now();
    const sfuByUid = new Map<string, SfuParticipant>();
    sfuParticipants.forEach((p) => {
      if (!p.uid || p.uid === userId) return;
      sfuByUid.set(p.uid, p);
    });

    const isSfuFresh = (p: SfuParticipant): boolean => {
      if (p.removed) return false;
      const connected = Boolean(p.connected || p.hasActiveSession);
      if (!connected) return false;
      if (typeof p.lastSeenAt === 'number' && p.lastSeenAt > 0) {
        return now - p.lastSeenAt <= PARTICIPANT_STALE_MS;
      }
      return true;
    };

    const byUid = new Map<
      string,
      {
        uid: string;
        name: string;
        role: string;
        handRaised: boolean;
        canSpeak: boolean;
        canPublishCamera: boolean;
        forceMuted: boolean;
        connected: boolean;
      }
    >();

    moderationParticipants.forEach((p) => {
      if (p.userId === userId || p.removed) return;
      if (typeof p.joinedAt === 'number' && p.joinedAt > 0 && now - p.joinedAt > PARTICIPANT_STALE_MS) {
        return;
      }
      const sfu = sfuByUid.get(p.userId);
      // If the SFU worker knows this user and says they left/disconnected or were removed, hide them.
      if (sfu && !isSfuFresh(sfu)) {
        return;
      }
      byUid.set(p.userId, {
        uid: p.userId,
        name: p.name,
        role: p.role,
        handRaised: Boolean(p.handRaised),
        canSpeak: Boolean(p.canSpeak),
        canPublishCamera: false,
        forceMuted: Boolean(p.forceMuted),
        connected: sfu ? isSfuFresh(sfu) : false,
      });
    });

    sfuParticipants.forEach((p) => {
      if (p.uid === userId || !isSfuFresh(p)) return;
      const existing = byUid.get(p.uid);
      byUid.set(p.uid, {
        uid: p.uid,
        name: p.name || existing?.name || 'Member',
        role: p.role || existing?.role || 'student',
        handRaised: Boolean(existing?.handRaised || p.handRaised),
        canSpeak: Boolean(p.canSpeak),
        canPublishCamera: Boolean(p.canPublishCamera),
        forceMuted: Boolean(p.forceMuted),
        connected: true,
      });
    });
    return Array.from(byUid.values());
  }, [moderationParticipants, sfuParticipants, userId]);

  const featuredRemoteTile =
    remoteTiles.find((t) => t.isScreen) ||
    remoteTiles.find((t) => t.isHost) ||
    remoteTiles[0];
  const secondaryRemoteTiles = featuredRemoteTile
    ? remoteTiles.filter((t) => t.tileKey !== featuredRemoteTile.tileKey)
    : [];

  const recordedByOther = Boolean(
    recordingState?.isRecording &&
      recordingState.recordingByUid &&
      recordingState.recordingByUid !== userId &&
      !recordingActive,
  );
  const activeCoHosts = mergedParticipants.filter(
    (p) => isHostRole(p.role) && p.connected,
  );

  const liveParams = new URLSearchParams({
    view: 'live',
    video: 'sfu',
    room: roomId,
    subject,
    title: courseTitle,
  });
  const liveInviteUrl = `${window.location.origin}${window.location.pathname}?${liveParams.toString()}`;
  const whatsappInviteUrl = buildWhatsAppUrl(
    `Kingsbridge Tuition Center Portal\n${subject} (${courseTitle})\nTap to join live class:\n${liveInviteUrl}`,
  );

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(
        `Kingsbridge Tuition Center Portal — ${subject}\n${liveInviteUrl}`,
      );
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      setErrorMsg('Could not copy automatically. Use the WhatsApp button to share.');
    }
  };

  return (
    <div className="flex-1 bg-[#13201B] flex flex-col">
      {/* Top Bar */}
      <div className="px-3 sm:px-4 py-2 bg-[#0D1713] border-b border-white/10 flex items-center justify-between gap-2 text-xs text-white/85">
        <div className="flex items-center gap-2 min-w-0">
          {inCall && connState === 'connected' ? (
            <span
              title="Connected via Cloudflare SFU"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded whitespace-nowrap shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#6CE9A6]" />
              Live
            </span>
          ) : inCall && failedCount > 0 ? (
            <span
              title="Cloudflare SFU disconnected"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#7A271A] text-white rounded whitespace-nowrap shrink-0"
            >
              Offline
            </span>
          ) : inCall ? (
            <span
              title="Connecting to Cloudflare SFU"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#9C7125]/80 text-white rounded whitespace-nowrap shrink-0"
            >
              Connecting
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded whitespace-nowrap shrink-0">
              SFU
            </span>
          )}
          <span className="font-semibold text-white truncate">{subject}</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-white/70 whitespace-nowrap shrink-0">
            <Users className="w-3 h-3" />
            {mergedParticipants.length}
          </span>
        </div>

        <div className="relative flex items-center gap-1.5 shrink-0" ref={shareMenuRef}>
          <button
            type="button"
            onClick={() => setShowShareMenu((v) => !v)}
            aria-expanded={showShareMenu}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
              showShareMenu
                ? 'bg-[#0F4C3A] text-white'
                : 'text-white/90 bg-white/10 hover:bg-white/20'
            }`}
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-[#6CE9A6]" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span>{copiedLink ? 'Copied!' : 'Invite'}</span>
          </button>
          {showShareMenu && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-48 bg-[#0D1713] border border-white/15 rounded-lg shadow-xl py-1 z-40 text-xs text-white"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  handleCopyInvite();
                  setShowShareMenu(false);
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-white/10 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-white/75" />
                Copy Class Link
              </button>
              <a
                href={whatsappInviteUrl}
                target="_blank"
                rel="noopener noreferrer"
                role="menuitem"
                onClick={() => setShowShareMenu(false)}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-white/10"
              >
                <Share2 className="w-3.5 h-3.5 text-[#6CE9A6]" />
                Share on WhatsApp
              </a>
              {isStaff && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowDiagnostics((v) => !v);
                    setShowShareMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-white/10 border-t border-white/10 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5 text-white/75" />
                  {showDiagnostics ? 'Hide Diagnostics' : 'SFU Diagnostics'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showDiagnostics && (
        <div className="px-4 py-3 bg-[#09110E] border-b border-white/10 text-[11px] text-white/80 space-y-1.5">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              <strong className="text-white/60">Worker:</strong>{' '}
              {workerUrl || 'Not configured (VITE_SFU_WORKER_URL)'}
            </span>
            <span>
              <strong className="text-white/60">Session:</strong>{' '}
              {sessionId ? `${sessionId.slice(0, 12)}…` : 'None'}
            </span>
            <span>
              <strong className="text-white/60">PC / ICE:</strong> {connState} / {iceState}
            </span>
            <span>
              <strong className="text-white/60">Track Version:</strong> {trackVersion}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-white/65">
            <span>Published tracks: {publishedRef.current.size}</span>
            <span>Remote tracks discovered: {remoteTracksList.length}</span>
            <span>Subscribed tracks: {subscribedRef.current.size}</span>
            <span>TURN: Disabled (SFU only)</span>
          </div>
        </div>
      )}

      {recordingNotice && (
        <div className="px-4 py-2 bg-kb-brass-soft-alt border-b border-[#9C7125]/40 text-xs font-medium text-kb-brass-dark flex items-center justify-between gap-2">
          <span>{recordingNotice}</span>
          <button
            type="button"
            onClick={() => setRecordingNotice('')}
            aria-label="Dismiss warning"
            className="p-0.5 rounded hover:bg-[#9C7125]/15 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {recordingError && (
        <div className="px-4 py-2 bg-kb-danger-soft border-b border-[#B42318]/30 text-xs font-medium text-kb-danger-text flex items-center justify-between gap-2">
          <span>{recordingError}</span>
          <button
            type="button"
            onClick={() => setRecordingError('')}
            aria-label="Dismiss recording error"
            className="p-0.5 rounded hover:bg-[#B42318]/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {savedRecording && (
        <div className="px-4 py-2.5 bg-kb-emerald-soft border-b border-kb-emerald-border/25 text-xs text-kb-emerald-text flex flex-wrap items-center justify-between gap-2">
          <span>
            {savedRecording.downloadTriggered ? (
              <>
                <strong>Recording finalized &amp; download started:</strong>{' '}
                <code>{savedRecording.filename}</code> (
                {formatRecordingDuration(savedRecording.durationMs)},{' '}
                {formatRecordingBytes(savedRecording.sizeBytes)})
              </>
            ) : (
              <>
                <strong>Recording ready — download needs manual click:</strong>{' '}
                <code>{savedRecording.filename}</code>
              </>
            )}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const retry = triggerBlobDownload(savedRecording.blob, savedRecording.filename);
                if (retry.ok) {
                  setSavedRecording((prev) => {
                    if (!prev) return null;
                    if (prev.objectUrl) {
                      try {
                        URL.revokeObjectURL(prev.objectUrl);
                      } catch {
                        // ignore
                      }
                    }
                    return {...prev, downloadTriggered: true, objectUrl: retry.objectUrl};
                  });
                  setRecordingError('');
                } else {
                  setRecordingError('Could not trigger browser download. Please check browser permissions.');
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Download Recording
            </button>
            <button
              type="button"
              onClick={() => {
                if (savedRecording.objectUrl) {
                  try {
                    URL.revokeObjectURL(savedRecording.objectUrl);
                  } catch {
                    // ignore
                  }
                }
                setSavedRecording(null);
              }}
              aria-label="Dismiss saved recording"
              className="p-0.5 rounded hover:bg-[#0F4C3A]/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {backendMissing && (
        <div className="px-4 py-2.5 bg-kb-brass-soft-alt border-b border-[#9C7125]/40 text-xs font-medium text-kb-brass-dark flex flex-wrap items-center justify-between gap-2">
          <span>
            Cloudflare SFU endpoints (<code>/api/rooms/{roomId}/sfu/*</code>) are temporarily
            unavailable on <code>vptu-live-classroom</code>. Please retry connecting to SFU.
          </span>
          <button
            type="button"
            disabled={joining}
            onClick={() => void handleRetrySfu()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${joining ? 'animate-spin' : ''}`} />
            Retry SFU
          </button>
        </div>
      )}

      {partialNotice && (
        <div className="px-4 py-2 bg-kb-brass-soft-alt border-b border-[#9C7125]/30 text-xs font-medium text-kb-brass-dark">
          {partialNotice}
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-2.5 bg-kb-danger-soft border-b border-[#B42318]/30 text-xs font-medium text-kb-danger-text flex flex-wrap items-center justify-between gap-2">
          <span>{errorMsg}</span>
          {canRetrySfu && !backendMissing && (
            <button
              type="button"
              disabled={joining}
              onClick={() => void handleRetrySfu()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#B42318] text-white rounded hover:bg-[#912018] disabled:opacity-60 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${joining ? 'animate-spin' : ''}`} />
              Retry SFU
            </button>
          )}
        </div>
      )}

      {endedNotice && !inCall && (
        <div className="px-4 py-2.5 bg-kb-emerald-soft border-b border-kb-emerald-border/20 text-xs font-medium text-kb-emerald-text">
          {endedNotice}
        </div>
      )}

      {!inCall ? (
        <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
          <div className="max-w-md w-full bg-kb-surface rounded-xl p-6 sm:p-8 text-center space-y-5 shadow-lg">
            <div className="w-14 h-14 mx-auto rounded-full bg-kb-brass-soft-alt text-kb-brass-dark flex items-center justify-center">
              {isStaff ? <Radio className="w-7 h-7" /> : <Eye className="w-7 h-7" />}
            </div>

            {!isAuthenticated ? (
              <>
                <div className="space-y-1.5">
                  <span className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#0F4C3A] text-white rounded">
                    Cloudflare SFU
                  </span>
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">
                    Join {subject} Live
                  </h2>
                  <p className="text-sm text-kb-muted">
                    Sign in to join the live classroom for{' '}
                    <strong className="text-kb-ink">{courseTitle}</strong>.
                  </p>
                </div>
                {onSignIn && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#0F4C3A] text-white rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                    Sign In to Join Live Class
                  </button>
                )}
              </>
            ) : !workerUrl ? (
              <div className="space-y-2">
                <h2 className="font-serif text-xl font-semibold text-kb-ink">
                  SFU Worker URL Not Set
                </h2>
                <p className="text-sm text-kb-muted">
                  Set the public <code>VITE_SFU_WORKER_URL</code> environment variable to enable
                  Cloudflare SFU for live classroom video.
                </p>
              </div>
            ) : isStaff ? (
              <>
                <div className="space-y-1.5">
                  <span className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#0F4C3A] text-white rounded">
                    Cloudflare SFU
                  </span>
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">
                    Go Live — {subject}
                  </h2>
                  <p className="text-sm text-kb-muted">
                    Upload once to Cloudflare SFU so 50+ students can watch without peer-to-peer
                    mesh load.
                  </p>
                </div>
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleStartPresenter(false)}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                  >
                    <Radio className="w-4 h-4" />
                    {joining ? 'Starting Broadcast...' : 'Start Broadcast (Cam & Mic)'}
                  </button>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleStartPresenter(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-emerald-border/30 text-kb-emerald-text bg-kb-canvas rounded-lg hover:bg-kb-emerald-soft disabled:opacity-60 cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    Start Broadcast — Voice Only
                  </button>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleJoinViewer()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-border text-kb-ink bg-kb-canvas rounded-lg hover:bg-kb-subtle disabled:opacity-60 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    Join as Viewer
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <span className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#0F4C3A] text-white rounded">
                    Cloudflare SFU
                  </span>
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">
                    Join {subject} Live
                  </h2>
                  <p className="text-sm text-kb-muted">
                    You will join with your <strong>microphone off</strong> and{' '}
                    <strong>camera off</strong>. Raise your hand to ask your tutor for permission to
                    speak.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={joining || effectiveRemoved}
                  onClick={() => void handleJoinViewer()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#0F4C3A] text-white rounded-lg hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  {joining ? 'Joining Live Class...' : 'Join Live Class (Muted & Cam Off)'}
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between p-3 sm:p-4 gap-3">
          {!isStaff && (effectiveCanSpeak || effectiveCanCamera) && (
            <div className="px-4 py-2 rounded-lg bg-[#0F4C3A] border border-[#6CE9A6]/40 text-white text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {effectiveCanSpeak && effectiveCanCamera
                  ? 'Your tutor allowed you to use your microphone and camera.'
                  : effectiveCanSpeak
                    ? micMuted || !hasPublishedMic
                      ? 'Your tutor allowed you to speak. Tap Unmute below.'
                      : 'Your microphone is active. Tap Mute below anytime.'
                    : 'Your tutor allowed you to turn on your camera.'}
              </span>
            </div>
          )}

          {/* Main Video Stage */}
          {isStaff && !watchOnly && !featuredRemoteTile ? (
            <div className="relative bg-[#0D1713] border border-[#B42318]/60 rounded-lg overflow-hidden min-h-[280px] sm:min-h-[380px] flex-1 flex items-center justify-center">
              {hasPublishedCam || sharingScreen ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-contain bg-black ${
                    facingMode === 'user' && !sharingScreen ? 'scale-x-[-1]' : ''
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-white/80 p-6 text-center">
                  <div className="w-16 h-16 rounded-full bg-[#0F4C3A] border border-white/20 flex items-center justify-center font-serif text-2xl font-semibold text-white">
                    {userName.trim().slice(0, 1).toUpperCase() || 'T'}
                  </div>
                  <p className="text-sm font-medium text-white/90">SFU Voice Broadcast Active</p>
                </div>
              )}
              <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 text-[11px] font-medium bg-black/65 text-white rounded truncate">
                  {userName} · {sharingScreen ? 'Sharing Screen' : 'Presenter (SFU)'}
                </span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-black/65 text-white/90">
                  {micMuted || !hasPublishedMic ? (
                    <MicOff className="w-3 h-3 text-[#FDA29B]" />
                  ) : (
                    <Mic className="w-3 h-3 text-[#6CE9A6]" />
                  )}
                </span>
              </div>
            </div>
          ) : featuredRemoteTile ? (
            <SfuRemoteVideoTile
              tile={featuredRemoteTile}
              speakerMuted={speakerMuted}
              connState={connState}
              isFeatured
            />
          ) : (
            <div className="flex-1 min-h-[280px] bg-[#0D1713] border border-white/10 rounded-lg flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#0F4C3A]/40 border border-white/15 flex items-center justify-center text-white/80">
                <Radio className="w-6 h-6 animate-pulse" />
              </div>
              <p className="font-serif text-lg text-white">
                {backendMissing
                  ? 'Waiting for SFU Worker backend routes'
                  : 'Waiting for your tutor to publish on SFU...'}
              </p>
              <p className="text-xs text-white/65 max-w-sm">
                Connected via Cloudflare Realtime SFU polling. Stay on this screen and the tutor
                broadcast will appear automatically once live.
              </p>
            </div>
          )}

          {/* Secondary tiles (permitted student speakers / presenter self-view) */}
          {(secondaryRemoteTiles.length > 0 ||
            (featuredRemoteTile && (hasPublishedCam || sharingScreen))) && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {featuredRemoteTile && (hasPublishedCam || sharingScreen) && (
                <div className="relative bg-[#0D1713] border border-kb-emerald-border rounded-lg overflow-hidden aspect-video flex items-center justify-center">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-contain bg-black ${
                      facingMode === 'user' && !sharingScreen ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded">
                    You
                  </span>
                </div>
              )}
              {secondaryRemoteTiles.map((tile) => (
                <SfuRemoteVideoTile
                  key={tile.tileKey}
                  tile={tile}
                  speakerMuted={speakerMuted}
                  connState={connState}
                />
              ))}
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setSpeakerMuted((v) => !v)}
              aria-label={speakerMuted ? 'Unmute Sound' : 'Sound On'}
              title={speakerMuted ? 'Unmute Sound' : 'Sound On'}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                speakerMuted ? 'bg-[#B42318] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span className="hidden md:inline">{speakerMuted ? 'Sound Off' : 'Sound'}</span>
            </button>

            {effectiveCanSpeak && (
              <button
                type="button"
                disabled={micBusy || joining}
                onClick={() => void handleToggleMic()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                  micMuted || !hasPublishedMic
                    ? 'bg-[#0F4C3A] text-white hover:bg-[#14634C]'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {micMuted || !hasPublishedMic ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                <span>
                  {micBusy
                    ? 'Updating...'
                    : !hasPublishedMic || micMuted
                      ? 'Unmute'
                      : 'Mute'}
                </span>
              </button>
            )}

            {effectiveCanCamera && (
              <button
                type="button"
                onClick={() => void handleToggleCam()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                  camOff || !hasPublishedCam
                    ? 'bg-[#0F4C3A] text-white hover:bg-[#14634C]'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {camOff || !hasPublishedCam ? (
                  <VideoOff className="w-4 h-4" />
                ) : (
                  <Video className="w-4 h-4" />
                )}
                <span>{!hasPublishedCam || camOff ? 'Cam On' : 'Cam Off'}</span>
              </button>
            )}

            {isStaff && isAuthenticated && (
              <button
                type="button"
                disabled={recordingBusy || recordedByOther}
                onClick={() =>
                  recordingActive ? void stopRecordingInternal() : handleOpenRecordConfirm()
                }
                aria-label={
                  recordingActive
                    ? 'Stop Recording'
                    : recordedByOther
                      ? `${recordingState?.recordingByName || 'Another host'} is recording`
                      : 'Record Class'
                }
                title={
                  recordingActive
                    ? 'Stop Recording'
                    : recordedByOther
                      ? `${recordingState?.recordingByName || 'Another host'} is currently recording this class`
                      : 'Record Class'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-60 whitespace-nowrap ${
                  recordingActive
                    ? 'bg-[#B42318] text-white hover:bg-[#912018] cursor-pointer'
                    : recordedByOther
                      ? 'bg-[#912018]/35 text-[#FECACA] border border-[#FDA29B]/40 cursor-not-allowed'
                      : 'bg-white/15 text-white hover:bg-white/25 cursor-pointer'
                }`}
              >
                {recordingActive ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>{formatRecordingDuration(recordingElapsedMs)}</span>
                  </>
                ) : recordedByOther ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-[#FDA29B] animate-pulse shrink-0" />
                    <span className="hidden sm:inline">Recording</span>
                  </>
                ) : (
                  <>
                    <Disc className="w-4 h-4 text-[#FDA29B]" />
                    <span className="hidden sm:inline">
                      {recordingBusy ? 'Starting...' : 'Record'}
                    </span>
                  </>
                )}
              </button>
            )}

            {isStaff && (
              <button
                type="button"
                onClick={() => void handleToggleScreenShare()}
                aria-label={sharingScreen ? 'Stop Sharing' : 'Share Screen'}
                title={sharingScreen ? 'Stop Sharing' : 'Share Screen'}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                  sharingScreen ? 'bg-[#0F4C3A] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <MonitorUp className="w-4 h-4" />
                <span className="hidden md:inline">
                  {sharingScreen ? 'Stop Share' : 'Share'}
                </span>
              </button>
            )}

            {isStaff && (
              <button
                type="button"
                onClick={() => setShowParticipantsBar((v) => !v)}
                aria-label={`Participants (${mergedParticipants.length})`}
                title="Manage Participants & Permissions"
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                  showParticipantsBar ? 'bg-[#0F4C3A] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Users className="w-4 h-4" />
                <span className="hidden sm:inline">Participants</span>
                <span>({mergedParticipants.length})</span>
              </button>
            )}

            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setShowMoreMenu((v) => !v)}
                aria-expanded={showMoreMenu}
                aria-haspopup="menu"
                aria-label="More call options"
                title="More call options"
                className={`inline-flex items-center justify-center px-2.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  showMoreMenu ? 'bg-[#0F4C3A] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showMoreMenu && (
                <div
                  role="menu"
                  className="absolute right-0 bottom-full mb-2 w-48 bg-[#0D1713] border border-white/15 rounded-lg shadow-xl py-1 z-40 text-xs text-white"
                >
                  {effectiveCanCamera && hasPublishedCam && !camOff && !sharingScreen && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMoreMenu(false);
                        void handleFlipCamera();
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-white/10 cursor-pointer"
                    >
                      <SwitchCamera className="w-3.5 h-3.5 text-white/75" />
                      Flip Camera
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleReconnect();
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-white/10 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-white/75" />
                    Reconnect SFU
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (isStaff && !watchOnly) {
                  setShowExitConfirm(true);
                } else {
                  void closePeerAndTracks(true, false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <PhoneOff className="w-4 h-4" />
              <span>{isStaff && !watchOnly ? 'End' : 'Leave'}</span>
            </button>
          </div>

          {/* Tutor Moderation Panel with Separate Mic & Camera Controls */}
          {isStaff && showParticipantsBar && (
            <div className="bg-[#0D1713] border border-white/10 rounded-lg p-3 space-y-2 max-h-64 overflow-y-auto">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/65">
                SFU Participants &amp; Permissions ({mergedParticipants.length})
              </p>
              {mergedParticipants.length === 0 ? (
                <p className="text-xs text-white/55">No students have joined this room yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {mergedParticipants.map((p) => {
                    const peerIsHost = isHostRole(p.role);
                    const busy = busyModerationUid === p.uid;
                    return (
                      <div
                        key={p.uid}
                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-medium text-white truncate">{p.name}</span>
                          <span className="text-white/50 text-[11px]">{p.role}</span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] rounded font-semibold ${
                              p.connected
                                ? 'bg-[#0F4C3A] text-[#6CE9A6]'
                                : 'bg-white/10 text-white/60'
                            }`}
                          >
                            {p.connected ? 'SFU Connected' : 'Roster'}
                          </span>
                          {p.handRaised && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#9C7125] text-white rounded">
                              Hand Raised
                            </span>
                          )}
                        </div>
                        {peerIsHost ? (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-white/10 text-white/85 rounded">
                              Co-Host
                            </span>
                            {recordingState?.isRecording && recordingState.recordingByUid === p.uid && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-[#B42318] text-white rounded">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                Recording
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleTutorSpeakToggle(p.uid, !(p.canSpeak && !p.forceMuted))
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded disabled:opacity-50 cursor-pointer ${
                                p.canSpeak && !p.forceMuted
                                  ? 'bg-white/15 text-white hover:bg-white/25'
                                  : 'bg-[#0F4C3A] text-white hover:bg-[#14634C]'
                              }`}
                            >
                              {p.canSpeak && !p.forceMuted ? (
                                <>
                                  <MicOff className="w-3 h-3" />
                                  Mute Mic
                                </>
                              ) : (
                                <>
                                  <Mic className="w-3 h-3" />
                                  Allow Mic
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleTutorCameraToggle(p.uid, !p.canPublishCamera)
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded disabled:opacity-50 cursor-pointer ${
                                p.canPublishCamera
                                  ? 'bg-white/15 text-white hover:bg-white/25'
                                  : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                              }`}
                            >
                              {p.canPublishCamera ? (
                                <>
                                  <CameraOff className="w-3 h-3" />
                                  Revoke Cam
                                </>
                              ) : (
                                <>
                                  <Camera className="w-3 h-3" />
                                  Allow Cam
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTutorRemove(p.uid)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#B42318]/80 text-white rounded hover:bg-[#B42318] disabled:opacity-50 cursor-pointer"
                            >
                              <UserX className="w-3 h-3" />
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {showRecordConfirm && isStaff && isAuthenticated && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-confirm-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-kb-surface rounded-xl shadow-xl border border-kb-border p-6 space-y-4 text-kb-ink">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-kb-danger-soft text-kb-danger-text flex items-center justify-center shrink-0">
                  <Disc className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="record-confirm-title" className="font-serif text-lg font-semibold">
                    Start Classroom Recording?
                  </h3>
                  <p className="text-xs text-kb-muted">
                    {subject} · {courseTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRecordConfirm(false)}
                aria-label="Close confirmation"
                className="p-1 text-kb-muted hover:text-kb-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!recordingFormat.supported ? (
              <div className="p-3 rounded-lg bg-kb-danger-soft border border-[#B42318]/25 text-xs text-kb-danger-text">
                {recordingFormat.reason || 'This browser cannot record classroom video.'}
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-kb-muted leading-relaxed">
                <p>
                  This records <strong className="text-kb-ink">tutor &amp; student audio and video</strong>,{' '}
                  <strong className="text-kb-ink">screen sharing</strong>, and the{' '}
                  <strong className="text-kb-ink">shared whiteboard / PDF lesson pages</strong> into one file.
                </p>
                <p>
                  A sticky <strong className="text-kb-danger-dark">Recording in progress</strong> banner will appear
                  immediately for every participant (including students who join late).
                </p>
                <p>
                  When stopped, the file (<strong>{recordingFormat.label}</strong>) downloads directly to your
                  device — it is not uploaded to cloud storage.
                </p>
                <div className="p-2.5 rounded-lg bg-kb-brass-soft-alt border border-[#9C7125]/30 text-kb-brass-dark">
                  <strong>Device &amp; memory note:</strong> Keep this browser tab open and the screen awake.
                  Mobile browsers (Android Chrome / iPhone Safari) may interrupt recording if you lock your phone
                  or switch apps, and long recordings use significant browser memory.
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRecordConfirm(false)}
                className="px-3.5 py-2 text-xs font-semibold text-kb-muted bg-kb-subtle rounded-lg hover:bg-kb-border cursor-pointer"
              >
                Cancel
              </button>
              {recordingFormat.supported && (
                <button
                  type="button"
                  disabled={recordingBusy}
                  onClick={() => void handleConfirmStartRecording()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                >
                  <Disc className="w-3.5 h-3.5" />
                  Start Recording
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showExitConfirm && isStaff && !watchOnly && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-confirm-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-kb-surface rounded-xl shadow-xl border border-kb-border p-6 space-y-4 text-kb-ink">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-kb-danger-soft text-kb-danger-text flex items-center justify-center shrink-0">
                  <PhoneOff className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="exit-confirm-title" className="font-serif text-lg font-semibold">
                    Leave or End Live Class?
                  </h3>
                  <p className="text-xs text-kb-muted">
                    {subject} · {courseTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                aria-label="Close exit options"
                className="p-1 text-kb-muted hover:text-kb-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-kb-muted leading-relaxed">
              {activeCoHosts.length > 0 ? (
                <div className="p-2.5 rounded-lg bg-kb-emerald-soft border border-kb-emerald-border/20 text-kb-emerald-text">
                  <strong>
                    {activeCoHosts.length === 1
                      ? `${activeCoHosts[0].name} is still hosting`
                      : `${activeCoHosts.length} co-hosts are still active`}
                  </strong>{' '}
                  in this room. Choose <strong>Leave Class</strong> to exit without interrupting them.
                </div>
              ) : (
                <p>
                  Choose <strong className="text-kb-ink">Leave Class</strong> to step out while keeping
                  the room open, or <strong className="text-kb-danger-dark">End for Everyone</strong> to close
                  the live session for all students.
                </p>
              )}
              {recordingActive && (
                <p className="text-kb-danger-dark font-medium">
                  Your active recording will stop and save to your device before exiting.
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="px-3.5 py-2 text-xs font-semibold text-kb-muted bg-kb-subtle rounded-lg hover:bg-kb-border cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  void closePeerAndTracks(true, false);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-kb-emerald-text bg-kb-emerald-soft border border-kb-emerald-border/25 rounded-lg hover:bg-[#D5E5DE] cursor-pointer"
              >
                Leave Class
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  void closePeerAndTracks(true, true);
                }}
                className="px-4 py-2 text-xs font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] cursor-pointer"
              >
                End for Everyone
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
