import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Activity,
  Check,
  Copy,
  Eye,
  Hand,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Radio,
  RefreshCw,
  SwitchCamera,
  UserX,
  Users,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
} from 'lucide-react';
import {buildWhatsAppUrl} from '../lib/catalog';
import {
  buildRtcConfiguration,
  deleteWebRtcSignal,
  fetchTurnIceConfig,
  getCachedTurnIceConfig,
  getSelectedIcePairDetails,
  removeVideoPeer,
  sendWebRtcSignal,
  subscribeToIncomingSignals,
  subscribeToVideoPeers,
  upsertVideoPeer,
  waitForIceGathering,
  type IceCandidateType,
  type IceGatherReport,
  type SelectedIcePairDetails,
  type TurnIceConfig,
  type VideoPeerPresence,
  type WebRtcSignalDoc,
} from '../lib/webrtcService';

export interface VideoCallState {
  inCall: boolean;
  watchOnly: boolean;
  micMuted: boolean;
  speakerMuted: boolean;
  hasLiveBroadcaster: boolean;
  connectedCount?: number;
  connectingCount?: number;
  failedCount?: number;
  usingRelay?: boolean;
}

interface ClassroomModerationParticipant {
  userId: string;
  name: string;
  role: string;
  handRaised: boolean;
  canSpeak?: boolean;
  forceMuted?: boolean;
}

interface BuiltInVideoPanelProps {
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
  handRaised?: boolean;
  onToggleHand?: () => void;
  canSpeakByTutor?: boolean;
  forceMutedByTutor?: boolean;
  removedByTutor?: boolean;
  moderationParticipants?: ClassroomModerationParticipant[];
  onAllowSpeak?: (targetUid: string, allow: boolean) => void;
  onMuteParticipant?: (targetUid: string) => void;
  onRemoveParticipant?: (targetUid: string) => void;
}

type PeerConnectionHealth = 'connecting' | 'reconnecting' | 'connected' | 'disconnected' | 'failed';
type SignalingStage = 'presence-only' | 'offer-sent' | 'offer-received' | 'answer-sent' | 'answer-received';

interface RemoteTile {
  uid: string;
  name: string;
  role: string;
  stream: MediaStream | null;
  micMuted: boolean;
  camOff: boolean;
  audioOnly: boolean;
  connState: PeerConnectionHealth;
  rawIceState?: string;
  rawConnState?: string;
  signalingStage?: SignalingStage;
  gatherReport?: IceGatherReport;
  iceTransport?: IceCandidateType;
  iceProtocol?: string;
  isRelayAttempt?: boolean;
  hasLiveAudioTrack?: boolean;
  hasLiveVideoTrack?: boolean;
  isHost: boolean;
  isBroadcasting: boolean;
}

function isHostRole(role: string): boolean {
  const lower = (role || '').toLowerCase();
  return (
    lower.includes('director') ||
    lower.includes('admin') ||
    lower.includes('tutor') ||
    lower.includes('developer') ||
    lower.includes('head of') ||
    lower.includes('coordinator')
  );
}

function isBroadcastingPeer(peer: Pick<VideoPeerPresence, 'camOff' | 'micMuted'>): boolean {
  return !peer.camOff || !peer.micMuted;
}

async function acquireUserMedia(constraints: {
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
    } catch (fallbackErr) {
      const fbName = (fallbackErr as {name?: string})?.name || '';
      if (fbName !== 'OverconstrainedError' && fbName !== 'ConstraintNotSatisfiedError') {
        throw fallbackErr;
      }
      return await navigator.mediaDevices.getUserMedia({
        audio: constraints.audio ? true : false,
        video: Boolean(constraints.video),
      });
    }
  }
}

function RemoteVideoTile({
  tile,
  speakerMuted,
  isFeatured = false,
}: {
  tile: RemoteTile;
  speakerMuted: boolean;
  isFeatured?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const hasVideoTrack = Boolean(
    tile.stream &&
      tile.stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      !tile.camOff &&
      !tile.audioOnly,
  );
  const isConnected = tile.connState === 'connected';
  const isMediaLive = Boolean(
    isConnected && tile.stream && (hasVideoTrack || (!tile.micMuted && tile.hasLiveAudioTrack)),
  );
  const isReconnecting = tile.connState === 'reconnecting' || tile.connState === 'disconnected';
  const isFailed = tile.connState === 'failed';

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');
      if (tile.stream && hasVideoTrack) {
        if (videoEl.srcObject !== tile.stream) {
          videoEl.srcObject = tile.stream;
        }
        void videoEl.play().catch(() => {});
      } else if (!hasVideoTrack && videoEl.srcObject) {
        videoEl.srcObject = null;
      }
    }
    const audioEl = audioRef.current;
    if (audioEl) {
      audioEl.setAttribute('playsinline', 'true');
      audioEl.setAttribute('webkit-playsinline', 'true');
      if (tile.stream) {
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
  }, [tile.stream, hasVideoTrack, speakerMuted]);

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
    if (el && el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const statusText = isConnected
    ? tile.audioOnly
      ? tile.micMuted
        ? 'Connected (mic muted)'
        : 'Connected — live voice'
      : tile.camOff
        ? 'Camera paused'
        : hasVideoTrack
          ? 'Connected'
          : 'Waiting for video frames...'
    : isFailed
      ? 'Could not connect audio/video on this network. Tap Reconnect to try again.'
      : isReconnecting
        ? 'Connection dropped — reconnecting...'
        : 'Connecting audio & video...';

  return (
    <div
      ref={containerRef}
      className={`relative bg-[#0D1713] border border-white/10 rounded-lg overflow-hidden flex items-center justify-center ${
        isFeatured ? 'w-full min-h-[300px] sm:min-h-[420px] flex-1' : 'aspect-video'
      }`}
    >
      {hasVideoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-contain bg-black"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-white/80 p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-[#0F4C3A] border border-white/20 flex items-center justify-center font-serif text-2xl font-semibold text-white">
            {tile.name.trim().slice(0, 1).toUpperCase() || 'T'}
          </div>
          <p className="text-sm font-semibold text-white/95">{tile.name}</p>
          <p className="text-xs text-white/65 max-w-xs">{statusText}</p>
        </div>
      )}
      <audio ref={audioRef} autoPlay playsInline muted={speakerMuted} className="sr-only" />
      {audioBlocked && !speakerMuted && tile.stream && isConnected && (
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
        <div className="flex items-center gap-1.5 min-w-0">
          {isMediaLive && (tile.isHost || tile.isBroadcasting) ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#B42318] text-white rounded">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              {tile.isHost ? 'Live Teacher' : 'Live'}
            </span>
          ) : isConnected ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#0F4C3A] text-white rounded">
              <span className="w-1.5 h-1.5 rounded-full bg-[#6CE9A6]" />
              Connected
            </span>
          ) : isFailed ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#7A271A] text-white rounded">
              Not Connected
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#9C7125] text-white rounded">
              {isReconnecting ? (tile.isRelayAttempt ? 'Relay Retry' : 'Reconnecting') : 'Connecting'}
            </span>
          )}
          {isConnected && tile.iceTransport && tile.iceTransport !== 'unknown' && (
            <span className="px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide bg-black/60 text-white/85 rounded">
              {tile.iceTransport === 'relay' ? 'Relay' : 'Direct'}
            </span>
          )}
        </div>
        {hasVideoTrack && (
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
          {tile.micMuted ? <MicOff className="w-3 h-3 text-[#FDA29B]" /> : <Mic className="w-3 h-3 text-[#6CE9A6]" />}
        </span>
      </div>
    </div>
  );
}

export function BuiltInVideoPanel({
  roomId,
  subject,
  courseTitle,
  userId,
  userName,
  userRole,
  isStaff = false,
  isAdmin = false,
  isAuthenticated,
  onCallStateChange,
  onStartLiveClass,
  onEndLiveClass,
  onSignIn,
  handRaised = false,
  onToggleHand,
  canSpeakByTutor = false,
  forceMutedByTutor = false,
  removedByTutor = false,
  moderationParticipants = [],
  onAllowSpeak,
  onMuteParticipant,
  onRemoveParticipant,
}: BuiltInVideoPanelProps) {
  const [inCall, setInCall] = useState(false);
  const [watchOnly, setWatchOnly] = useState(false);
  const [joining, setJoining] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [errorMsg, setErrorMsg] = useState('');
  const [endedNotice, setEndedNotice] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showParticipantsBar, setShowParticipantsBar] = useState(isStaff);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [turnConfig, setTurnConfig] = useState<TurnIceConfig>(() => getCachedTurnIceConfig());
  const [localStreamVersion, setLocalStreamVersion] = useState(0);

  const [waitingPeers, setWaitingPeers] = useState<VideoPeerPresence[]>([]);
  const [remoteTiles, setRemoteTiles] = useState<RemoteTile[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const turnConfigRef = useRef<TurnIceConfig>(getCachedTurnIceConfig());
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const peerStatesRef = useRef<Map<string, PeerConnectionHealth>>(new Map());
  const peerMetaRef = useRef<Map<string, VideoPeerPresence>>(new Map());
  const peerModeRef = useRef<Map<string, 'all' | 'relay'>>(new Map());
  const iceTransportRef = useRef<Map<string, IceCandidateType>>(new Map());
  const iceProtocolRef = useRef<Map<string, string>>(new Map());
  const signalingStageRef = useRef<Map<string, SignalingStage>>(new Map());
  const gatherReportRef = useRef<Map<string, IceGatherReport>>(new Map());
  const retryCountRef = useRef<Map<string, number>>(new Map());
  const retryTimerRef = useRef<Map<string, number>>(new Map());
  const watchdogTimerRef = useRef<Map<string, number>>(new Map());
  const peerGenRef = useRef<Map<string, number>>(new Map());
  const offeredToRef = useRef<Set<string>>(new Set());
  const makingOfferRef = useRef<Set<string>>(new Set());
  const inCallRef = useRef(false);
  const watchOnlyRef = useRef(false);
  const audioOnlyRef = useRef(false);
  const camOffRef = useRef(false);
  const micMutedRef = useRef(false);
  const onStartLiveClassRef = useRef(onStartLiveClass);
  const onEndLiveClassRef = useRef(onEndLiveClass);

  useEffect(() => {
    audioOnlyRef.current = audioOnly;
    camOffRef.current = camOff;
    micMutedRef.current = micMuted;
  }, [audioOnly, camOff, micMuted]);

  useEffect(() => {
    onStartLiveClassRef.current = onStartLiveClass;
    onEndLiveClassRef.current = onEndLiveClass;
  }, [onEndLiveClass, onStartLiveClass]);

  const clearPeerTimers = useCallback((peerUid: string) => {
    const retryTimer = retryTimerRef.current.get(peerUid);
    if (retryTimer !== undefined) {
      window.clearTimeout(retryTimer);
      retryTimerRef.current.delete(peerUid);
    }
    const watchdogTimer = watchdogTimerRef.current.get(peerUid);
    if (watchdogTimer !== undefined) {
      window.clearTimeout(watchdogTimer);
      watchdogTimerRef.current.delete(peerUid);
    }
  }, []);

  const syncTiles = useCallback(() => {
    const tiles: RemoteTile[] = [];
    peerMetaRef.current.forEach((meta, uid) => {
      if (uid === userId) return;
      const stream = remoteStreamsRef.current.get(uid) || null;
      const hasLiveAudioTrack = Boolean(stream?.getAudioTracks().some((t) => t.readyState === 'live'));
      const hasLiveVideoTrack = Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live'));
      const pc = peersRef.current.get(uid);
      tiles.push({
        uid,
        name: meta.name,
        role: meta.role,
        stream,
        micMuted: meta.micMuted,
        camOff: meta.camOff,
        audioOnly: meta.audioOnly,
        connState: peerStatesRef.current.get(uid) || 'connecting',
        rawIceState: pc?.iceConnectionState || 'none',
        rawConnState: pc?.connectionState || 'none',
        signalingStage: signalingStageRef.current.get(uid) || 'presence-only',
        gatherReport: gatherReportRef.current.get(uid),
        iceTransport: iceTransportRef.current.get(uid) || 'unknown',
        iceProtocol: iceProtocolRef.current.get(uid) || '',
        isRelayAttempt: peerModeRef.current.get(uid) === 'relay',
        hasLiveAudioTrack,
        hasLiveVideoTrack,
        isHost: isHostRole(meta.role),
        isBroadcasting: isBroadcastingPeer(meta),
      });
    });
    // Put active broadcasters first, then hosts/tutors
    tiles.sort((a, b) => {
      const broadcastDiff = Number(b.isBroadcasting) - Number(a.isBroadcasting);
      if (broadcastDiff !== 0) return broadcastDiff;
      return Number(b.isHost) - Number(a.isHost);
    });
    setRemoteTiles(tiles);
  }, [userId]);

  const loadTurnConfig = useCallback(async (forceRefresh = false): Promise<TurnIceConfig> => {
    const cfg = await fetchTurnIceConfig(forceRefresh);
    turnConfigRef.current = cfg;
    setTurnConfig(cfg);
    return cfg;
  }, []);

  // Pre-fetch backend TURN configuration on mount so diagnostics & initial calls are ready immediately
  useEffect(() => {
    if (!isAuthenticated) return;
    void loadTurnConfig(false);
  }, [isAuthenticated, loadTurnConfig]);

  const closePeer = useCallback(
    (peerUid: string, preserveRetryState = false) => {
      clearPeerTimers(peerUid);
      const pc = peersRef.current.get(peerUid);
      if (pc) {
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.ontrack = null;
        pc.close();
        peersRef.current.delete(peerUid);
      }
      peerGenRef.current.set(peerUid, (peerGenRef.current.get(peerUid) || 0) + 1);
      remoteStreamsRef.current.delete(peerUid);
      peerStatesRef.current.delete(peerUid);
      iceTransportRef.current.delete(peerUid);
      iceProtocolRef.current.delete(peerUid);
      signalingStageRef.current.delete(peerUid);
      gatherReportRef.current.delete(peerUid);
      offeredToRef.current.delete(peerUid);
      makingOfferRef.current.delete(peerUid);
      if (!preserveRetryState) {
        peerModeRef.current.delete(peerUid);
        retryCountRef.current.delete(peerUid);
      }
      syncTiles();
    },
    [clearPeerTimers, syncTiles],
  );

  const attachOutgoingTrack = useCallback(
    async (pc: RTCPeerConnection, kind: 'audio' | 'video', track: MediaStreamTrack, stream: MediaStream) => {
      const existingTransceiver = pc
        .getTransceivers()
        .find((tr) => tr.receiver?.track?.kind === kind || tr.sender?.track?.kind === kind);
      if (existingTransceiver) {
        if (existingTransceiver.direction === 'recvonly') {
          existingTransceiver.direction = 'sendrecv';
        } else if (existingTransceiver.direction === 'inactive') {
          existingTransceiver.direction = 'sendonly';
        }
        await existingTransceiver.sender.replaceTrack(track).catch(() => {});
        return;
      }
      pc.addTrack(track, stream);
    },
    [],
  );

  const attachLocalTracks = useCallback(async (pc: RTCPeerConnection, isOffer: boolean) => {
    const existingKinds = new Set(pc.getSenders().map((s) => s.track?.kind).filter(Boolean));
    const localStream = localStreamRef.current;
    const activeScreenTrack = screenStreamRef.current?.getVideoTracks()[0];
    const tasks: Promise<void>[] = [];

    if (localStream) {
      localStream.getTracks().forEach((track) => {
        if (track.kind === 'video' && activeScreenTrack) {
          if (!existingKinds.has('video')) {
            tasks.push(
              attachOutgoingTrack(pc, 'video', activeScreenTrack, screenStreamRef.current || localStream),
            );
            existingKinds.add('video');
          }
        } else if (!existingKinds.has(track.kind)) {
          tasks.push(
            attachOutgoingTrack(pc, track.kind === 'video' ? 'video' : 'audio', track, localStream),
          );
          existingKinds.add(track.kind);
        }
      });
    }
    if (activeScreenTrack && !existingKinds.has('video')) {
      tasks.push(
        attachOutgoingTrack(
          pc,
          'video',
          activeScreenTrack,
          screenStreamRef.current || localStream || new MediaStream([activeScreenTrack]),
        ),
      );
      existingKinds.add('video');
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
    if (isOffer && pc.getTransceivers().length === 0) {
      // Viewer mode: explicitly request to receive teacher video & audio with zero camera/mic needed
      try {
        pc.addTransceiver('video', {direction: 'recvonly'});
        pc.addTransceiver('audio', {direction: 'recvonly'});
      } catch {
        // Older browsers rely on offerToReceiveAudio/Video options below
      }
    }
  }, [attachOutgoingTrack]);

  const sendOfferInternal = useCallback(
    async (peerUid: string, pc: RTCPeerConnection, iceRestart = false) => {
      if (!inCallRef.current || makingOfferRef.current.has(peerUid)) return;
      makingOfferRef.current.add(peerUid);
      const isRelay = peerModeRef.current.get(peerUid) === 'relay';
      const hasTurn = turnConfigRef.current.turnConfigured;
      try {
        await attachLocalTracks(pc, true);
        if (!inCallRef.current || peersRef.current.get(peerUid) !== pc) return;
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
          iceRestart,
        });
        if (!inCallRef.current || peersRef.current.get(peerUid) !== pc) return;
        await pc.setLocalDescription(offer);
        const gatherTimeout = hasTurn ? (isRelay ? 8500 : 7000) : 3500;
        const gatherReport = await waitForIceGathering(pc, gatherTimeout, isRelay && hasTurn, hasTurn);
        gatherReportRef.current.set(peerUid, gatherReport);
        if (!inCallRef.current || peersRef.current.get(peerUid) !== pc) return;
        const finalSdp = pc.localDescription?.sdp || offer.sdp || '';
        await sendWebRtcSignal(roomId, {
          fromUid: userId,
          toUid: peerUid,
          fromName: userName,
          fromRole: userRole,
          type: 'offer',
          sdp: finalSdp,
        });
        signalingStageRef.current.set(peerUid, 'offer-sent');
        syncTiles();
      } catch (err) {
        console.error('Could not send offer:', err);
        offeredToRef.current.delete(peerUid);
      } finally {
        makingOfferRef.current.delete(peerUid);
      }
    },
    [attachLocalTracks, roomId, syncTiles, userId, userName, userRole],
  );

  const scheduleRecoveryRef = useRef<(peerUid: string) => void>(() => {});

  const createPeerConnection = useCallback(
    (peerUid: string, _isOffer: boolean, forceMode?: 'all' | 'relay'): RTCPeerConnection => {
      clearPeerTimers(peerUid);
      const existing = peersRef.current.get(peerUid);
      if (existing) {
        existing.onconnectionstatechange = null;
        existing.oniceconnectionstatechange = null;
        existing.ontrack = null;
        existing.close();
      }
      const hasTurn = turnConfigRef.current.turnConfigured;
      const requestedMode: 'all' | 'relay' = forceMode || peerModeRef.current.get(peerUid) || 'all';
      const mode: 'all' | 'relay' = requestedMode === 'relay' && hasTurn ? 'relay' : 'all';
      peerModeRef.current.set(peerUid, mode);
      const gen = (peerGenRef.current.get(peerUid) || 0) + 1;
      peerGenRef.current.set(peerUid, gen);

      const pc = new RTCPeerConnection(buildRtcConfiguration(turnConfigRef.current, mode === 'relay'));

      const remoteStream = new MediaStream();
      remoteStreamsRef.current.set(peerUid, remoteStream);

      const isCurrentPc = () =>
        inCallRef.current && peersRef.current.get(peerUid) === pc && peerGenRef.current.get(peerUid) === gen;

      const publishRemoteStream = () => {
        if (!isCurrentPc()) return;
        remoteStreamsRef.current.set(peerUid, new MediaStream(remoteStream.getTracks()));
        syncTiles();
      };

      const checkTransport = () => {
        void getSelectedIcePairDetails(pc).then((details: SelectedIcePairDetails) => {
          if (!isCurrentPc() || details.type === 'unknown') return;
          const prevType = iceTransportRef.current.get(peerUid);
          const prevProto = iceProtocolRef.current.get(peerUid);
          if (prevType !== details.type || prevProto !== details.protocol) {
            iceTransportRef.current.set(peerUid, details.type);
            iceProtocolRef.current.set(peerUid, details.protocol);
            syncTiles();
          }
        });
      };

      pc.ontrack = (event) => {
        const existingIds = new Set(remoteStream.getTracks().map((t) => t.id));
        const registerTrack = (track: MediaStreamTrack) => {
          if (!existingIds.has(track.id)) {
            remoteStream.addTrack(track);
            existingIds.add(track.id);
          }
          track.onunmute = publishRemoteStream;
          track.onmute = publishRemoteStream;
          track.onended = publishRemoteStream;
        };
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach(registerTrack);
        }
        if (event.track) {
          registerTrack(event.track);
        }
        // Clone into a fresh MediaStream so React reliably re-binds audio/video elements
        publishRemoteStream();
      };

      const armWatchdog = (delayMs: number) => {
        const existingTimer = watchdogTimerRef.current.get(peerUid);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
        }
        const t = window.setTimeout(() => {
          watchdogTimerRef.current.delete(peerUid);
          if (!isCurrentPc()) return;
          const ice = pc.iceConnectionState;
          const conn = pc.connectionState;
          if (ice === 'connected' || ice === 'completed' || conn === 'connected') return;
          scheduleRecoveryRef.current(peerUid);
        }, delayMs);
        watchdogTimerRef.current.set(peerUid, t);
      };

      const updatePeerState = (rawState: string) => {
        if (!isCurrentPc()) return;
        let normalized: PeerConnectionHealth = 'connecting';
        if (rawState === 'completed' || rawState === 'connected') {
          normalized = 'connected';
          clearPeerTimers(peerUid);
          retryCountRef.current.set(peerUid, 0);
          checkTransport();
          window.setTimeout(checkTransport, 2000);
        } else if (rawState === 'failed') {
          normalized = 'failed';
        } else if (rawState === 'disconnected') {
          normalized = 'disconnected';
        } else if (rawState === 'reconnecting') {
          normalized = 'reconnecting';
        } else {
          normalized = 'connecting';
        }
        peerStatesRef.current.set(peerUid, normalized);
        syncTiles();
      };

      pc.onconnectionstatechange = () => {
        if (!isCurrentPc()) return;
        const connState = pc.connectionState;
        if (connState === 'connected') {
          updatePeerState('connected');
        } else if (connState === 'failed') {
          updatePeerState('failed');
          scheduleRecoveryRef.current(peerUid);
        } else if (connState === 'disconnected') {
          updatePeerState('disconnected');
          armWatchdog(6000);
        } else if (connState === 'connecting' || connState === 'new') {
          if (peerStatesRef.current.get(peerUid) !== 'reconnecting') {
            updatePeerState('connecting');
          }
          armWatchdog(15000);
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (!isCurrentPc()) return;
        const iceState = pc.iceConnectionState;
        if (iceState === 'connected' || iceState === 'completed') {
          updatePeerState(iceState);
        } else if (iceState === 'failed') {
          updatePeerState('failed');
          scheduleRecoveryRef.current(peerUid);
        } else if (iceState === 'disconnected') {
          updatePeerState('disconnected');
          armWatchdog(6000);
        } else if (iceState === 'checking' || iceState === 'new') {
          if (pc.connectionState !== 'connected') {
            if (peerStatesRef.current.get(peerUid) !== 'reconnecting') {
              updatePeerState('connecting');
            }
            armWatchdog(15000);
          }
        }
      };

      peersRef.current.set(peerUid, pc);
      armWatchdog(15000);
      return pc;
    },
    [clearPeerTimers, syncTiles],
  );

  const schedulePeerRecovery = useCallback(
    (peerUid: string) => {
      if (!inCallRef.current || !peerMetaRef.current.has(peerUid)) return;
      if (retryTimerRef.current.has(peerUid)) return;

      const prevAttempts = retryCountRef.current.get(peerUid) || 0;
      if (prevAttempts >= 3) {
        clearPeerTimers(peerUid);
        peerStatesRef.current.set(peerUid, 'failed');
        syncTiles();
        return;
      }

      const attempt = prevAttempts + 1;
      retryCountRef.current.set(peerUid, attempt);
      const useRelay = attempt >= 2 && turnConfigRef.current.turnConfigured;
      peerModeRef.current.set(peerUid, useRelay ? 'relay' : 'all');
      peerStatesRef.current.set(peerUid, 'reconnecting');
      syncTiles();

      // Higher UID leads recovery first; lower UID steps in after a short grace period
      // so neither side gets permanently stuck if the other device lost signaling.
      const isLeader = userId > peerUid;
      const delayMs = isLeader
        ? attempt === 1
          ? 1500
          : attempt === 2
            ? 2500
            : 4500
        : attempt === 1
          ? 4500
          : attempt === 2
            ? 6000
            : 8000;

      const timer = window.setTimeout(() => {
        retryTimerRef.current.delete(peerUid);
        if (!inCallRef.current || !peerMetaRef.current.has(peerUid)) return;
        const currentPc = peersRef.current.get(peerUid);
        if (
          currentPc &&
          (currentPc.iceConnectionState === 'connected' ||
            currentPc.iceConnectionState === 'completed' ||
            currentPc.connectionState === 'connected')
        ) {
          retryCountRef.current.set(peerUid, 0);
          return;
        }

        offeredToRef.current.add(peerUid);
        if (useRelay || !currentPc || currentPc.connectionState === 'closed' || currentPc.connectionState === 'failed') {
          const rebuilt = createPeerConnection(peerUid, true, useRelay ? 'relay' : 'all');
          void sendOfferInternal(peerUid, rebuilt, true);
        } else {
          void sendOfferInternal(peerUid, currentPc, true);
        }
      }, delayMs);
      retryTimerRef.current.set(peerUid, timer);
    },
    [clearPeerTimers, createPeerConnection, sendOfferInternal, syncTiles, userId],
  );

  useEffect(() => {
    scheduleRecoveryRef.current = schedulePeerRecovery;
  }, [schedulePeerRecovery]);

  const sendOfferTo = useCallback(
    async (peer: VideoPeerPresence, forceMode?: 'all' | 'relay') => {
      if (!inCallRef.current || offeredToRef.current.has(peer.uid)) return;
      offeredToRef.current.add(peer.uid);
      const pc = createPeerConnection(peer.uid, true, forceMode);
      await sendOfferInternal(peer.uid, pc, false);
    },
    [createPeerConnection, sendOfferInternal],
  );

  const renegotiateWithAllPeers = useCallback(async () => {
    const entries = Array.from(peersRef.current.entries());
    await Promise.allSettled(
      entries.map(([peerUid, pc]) => {
        if (pc.connectionState === 'closed') return Promise.resolve();
        return sendOfferInternal(peerUid, pc, false);
      }),
    );
  }, [sendOfferInternal]);

  const handleIncomingSignal = useCallback(
    async (sig: WebRtcSignalDoc) => {
      // Generous 10-minute window so phones with slightly skewed clocks don't drop live offers/answers
      if (Date.now() - sig.createdAt > 10 * 60 * 1000) {
        void deleteWebRtcSignal(roomId, sig.id);
        return;
      }
      if (!inCallRef.current || sig.fromUid === userId) {
        void deleteWebRtcSignal(roomId, sig.id);
        return;
      }

      try {
        if (sig.type === 'hangup') {
          closePeer(sig.fromUid);
        } else if (sig.type === 'offer' && sig.sdp) {
          let pc = peersRef.current.get(sig.fromUid);
          const isPolite = userId < sig.fromUid;
          const offerCollision =
            pc && (makingOfferRef.current.has(sig.fromUid) || pc.signalingState !== 'stable');

          if (offerCollision && !isPolite) {
            // Impolite peer ignores colliding offer to prevent glare
            return;
          }

          if (
            !pc ||
            pc.connectionState === 'closed' ||
            pc.connectionState === 'failed' ||
            pc.iceConnectionState === 'failed'
          ) {
            const desiredMode = peerModeRef.current.get(sig.fromUid) || 'all';
            pc = createPeerConnection(sig.fromUid, false, desiredMode);
          } else if (offerCollision && isPolite && pc.signalingState === 'have-local-offer') {
            try {
              await pc.setLocalDescription({type: 'rollback'});
            } catch {
              pc = createPeerConnection(sig.fromUid, false, peerModeRef.current.get(sig.fromUid) || 'all');
            }
          }

          const isRelay = peerModeRef.current.get(sig.fromUid) === 'relay';
          const hasTurn = turnConfigRef.current.turnConfigured;
          signalingStageRef.current.set(sig.fromUid, 'offer-received');
          await pc.setRemoteDescription({type: 'offer', sdp: sig.sdp});
          await attachLocalTracks(pc, false);
          if (!inCallRef.current || peersRef.current.get(sig.fromUid) !== pc) return;
          const answer = await pc.createAnswer();
          if (!inCallRef.current || peersRef.current.get(sig.fromUid) !== pc) return;
          await pc.setLocalDescription(answer);
          const gatherTimeout = hasTurn ? (isRelay ? 8500 : 7000) : 3500;
          const gatherReport = await waitForIceGathering(pc, gatherTimeout, isRelay && hasTurn, hasTurn);
          gatherReportRef.current.set(sig.fromUid, gatherReport);
          if (!inCallRef.current || peersRef.current.get(sig.fromUid) !== pc) return;
          const finalSdp = pc.localDescription?.sdp || answer.sdp || '';
          await sendWebRtcSignal(roomId, {
            fromUid: userId,
            toUid: sig.fromUid,
            fromName: userName,
            fromRole: userRole,
            type: 'answer',
            sdp: finalSdp,
          });
          signalingStageRef.current.set(sig.fromUid, 'answer-sent');
          syncTiles();
        } else if (sig.type === 'answer' && sig.sdp) {
          const pc = peersRef.current.get(sig.fromUid);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({type: 'answer', sdp: sig.sdp});
            signalingStageRef.current.set(sig.fromUid, 'answer-received');
            syncTiles();
          }
        }
      } catch (err) {
        console.error('Error handling signal:', err);
      } finally {
        void deleteWebRtcSignal(roomId, sig.id);
      }
    },
    [attachLocalTracks, closePeer, createPeerConnection, roomId, syncTiles, userId, userName, userRole],
  );

  // Sync active participants in the live broadcast
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsub = subscribeToVideoPeers(
      roomId,
      (rawPeers) => {
        // Ignore forgotten/crashed peer docs older than 4 hours so they don't keep showing "Live Now"
        const freshPeers = rawPeers.filter((p) => p.uid === userId || Date.now() - p.updatedAt < 4 * 60 * 60 * 1000);
        setWaitingPeers(freshPeers.filter((p) => p.uid !== userId));
        const activeIds = new Set(freshPeers.map((p) => p.uid));
        peerMetaRef.current = new Map(freshPeers.map((p) => [p.uid, p]));

        Array.from(peersRef.current.keys()).forEach((existingUid) => {
          if (!activeIds.has(existingUid)) {
            closePeer(existingUid);
          }
        });
        const peers = freshPeers;

        // Deterministic offerer avoids glare: higher UID sends offer.
        // Connect to all hosts/staff even if momentarily muted so their audio channel is always ready.
        if (inCallRef.current) {
          peers.forEach((peer) => {
            if (peer.uid === userId) return;
            if (watchOnlyRef.current && !isHostRole(peer.role) && !isBroadcastingPeer(peer)) {
              return;
            }
            if (userId > peer.uid && !peersRef.current.has(peer.uid)) {
              void sendOfferTo(peer);
            }
          });
        }
        syncTiles();
      },
      (msg) => setErrorMsg(msg),
    );
    return unsub;
  }, [closePeer, isAuthenticated, roomId, sendOfferTo, syncTiles, userId]);

  useEffect(() => {
    if (!isAuthenticated || !inCall) return;
    const unsub = subscribeToIncomingSignals(
      roomId,
      userId,
      (sig) => {
        void handleIncomingSignal(sig);
      },
      (msg) => setErrorMsg(msg),
    );
    return unsub;
  }, [handleIncomingSignal, inCall, isAuthenticated, roomId, userId]);

  // Recover automatically when mobile phones switch Wi-Fi <-> Mobile Data or return from background
  useEffect(() => {
    if (!inCall) return;
    const recoverStalledPeers = () => {
      if (!inCallRef.current) return;
      peerMetaRef.current.forEach((peer) => {
        if (peer.uid === userId) return;
        if (watchOnlyRef.current && !isHostRole(peer.role) && !isBroadcastingPeer(peer)) return;
        const pc = peersRef.current.get(peer.uid);
        const state = peerStatesRef.current.get(peer.uid);
        if (
          !pc ||
          state === 'failed' ||
          state === 'disconnected' ||
          pc.iceConnectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected'
        ) {
          retryCountRef.current.set(peer.uid, 0);
          schedulePeerRecovery(peer.uid);
        }
      });
    };

    const handleOnline = () => {
      setErrorMsg('');
      recoverStalledPeers();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (localVideoRef.current && localVideoRef.current.paused) {
          void localVideoRef.current.play().catch(() => {});
        }
        recoverStalledPeers();
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [inCall, schedulePeerRecovery, userId]);

  useEffect(() => {
    const el = localVideoRef.current;
    const nextStream = screenStreamRef.current || localStreamRef.current;
    if (el && nextStream) {
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
      if (el.srcObject !== nextStream) {
        el.srcObject = nextStream;
      }
      void el.play().catch(() => {});
    }
  }, [inCall, watchOnly, sharingScreen, camOff, audioOnly, localStreamVersion, remoteTiles.length]);

  const stopAllMediaAndPeers = useCallback(
    async (notifyLeave: boolean, markEnded = false) => {
      inCallRef.current = false;
      watchOnlyRef.current = false;
      setInCall(false);
      setWatchOnly(false);
      setSharingScreen(false);

      retryTimerRef.current.forEach((timer) => window.clearTimeout(timer));
      retryTimerRef.current.clear();
      watchdogTimerRef.current.forEach((timer) => window.clearTimeout(timer));
      watchdogTimerRef.current.clear();

      const peerIds = Array.from(peersRef.current.keys());
      const staleBroadcasterIds =
        markEnded && isAdmin
          ? Array.from(peerMetaRef.current.values())
              .filter((p) => p.uid !== userId && isBroadcastingPeer(p))
              .map((p) => p.uid)
          : [];

      peersRef.current.forEach((pc) => {
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.ontrack = null;
        pc.close();
      });
      peersRef.current.clear();
      remoteStreamsRef.current.clear();
      peerStatesRef.current.clear();
      peerModeRef.current.clear();
      iceTransportRef.current.clear();
      iceProtocolRef.current.clear();
      signalingStageRef.current.clear();
      gatherReportRef.current.clear();
      retryCountRef.current.clear();
      peerGenRef.current.clear();
      offeredToRef.current.clear();
      makingOfferRef.current.clear();

      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setRemoteTiles([]);

      if (notifyLeave && isAuthenticated) {
        // Delete own presence FIRST so room immediately stops showing "Live Now"
        const cleanupTasks: Promise<unknown>[] = [
          removeVideoPeer(roomId, userId),
          ...staleBroadcasterIds.map((uid) => removeVideoPeer(roomId, uid)),
          ...peerIds.map((toUid) =>
            sendWebRtcSignal(roomId, {
              fromUid: userId,
              toUid,
              fromName: userName,
              fromRole: userRole,
              type: 'hangup',
              sdp: '',
            }).catch(() => {}),
          ),
        ];
        if (markEnded) {
          peerMetaRef.current.delete(userId);
          staleBroadcasterIds.forEach((uid) => peerMetaRef.current.delete(uid));
          setWaitingPeers((prev) => prev.filter((p) => !staleBroadcasterIds.includes(p.uid)));
          cleanupTasks.push(Promise.resolve(onEndLiveClassRef.current?.()).catch(() => {}));
          setEndedNotice('Live class ended. Learners now see this class as ended.');
        }
        await Promise.allSettled(cleanupTasks);
      } else if (markEnded) {
        await Promise.resolve(onEndLiveClassRef.current?.()).catch(() => {});
        setEndedNotice('Live class ended.');
      }
    },
    [isAdmin, isAuthenticated, roomId, userId, userName, userRole],
  );

  useEffect(() => {
    const handleUnload = () => {
      if (inCallRef.current && isAuthenticated) {
        void removeVideoPeer(roomId, userId);
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      void stopAllMediaAndPeers(true, false);
    };
  }, [isAuthenticated, roomId, stopAllMediaAndPeers, userId]);

  // Enforce tutor moderation: if tutor removes or mutes a student, apply immediately on device
  useEffect(() => {
    if (isStaff || !removedByTutor) return;
    if (inCallRef.current) {
      void stopAllMediaAndPeers(true, false).then(() => {
        setEndedNotice('You were removed from this live lesson by the tutor.');
      });
    }
  }, [isStaff, removedByTutor, stopAllMediaAndPeers]);

  useEffect(() => {
    if (isStaff) return;
    if ((!canSpeakByTutor || forceMutedByTutor) && inCallRef.current && !watchOnlyRef.current) {
      const stream = localStreamRef.current;
      const audioTracks = stream ? stream.getAudioTracks() : [];
      const hadActiveAudio = audioTracks.some((t) => t.readyState === 'live');
      audioTracks.forEach((t) => {
        t.enabled = false;
        t.stop();
        stream?.removeTrack(t);
      });
      peersRef.current.forEach((pc) => {
        const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          void audioSender.replaceTrack(null);
        }
      });

      const hasLiveVideo = Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live'));
      const hasLiveScreen = Boolean(screenStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'));
      if (hasLiveVideo || hasLiveScreen) {
        // Keep the learner's camera active even while muted by the tutor
        if (hadActiveAudio || !micMutedRef.current) {
          setMicMuted(true);
          setLocalStreamVersion((v) => v + 1);
          void upsertVideoPeer(roomId, {
            uid: userId,
            name: userName,
            role: userRole,
            audioOnly: false,
            micMuted: true,
            camOff: camOffRef.current,
          }).catch(() => {});
        }
        return;
      }

      localStreamRef.current = null;
      watchOnlyRef.current = true;
      setWatchOnly(true);
      setAudioOnly(true);
      setMicMuted(true);
      setCamOff(true);
      setLocalStreamVersion((v) => v + 1);
      void upsertVideoPeer(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        audioOnly: true,
        micMuted: true,
        camOff: true,
      }).catch(() => {});
    }
  }, [canSpeakByTutor, forceMutedByTutor, isStaff, roomId, userId, userName, userRole]);

  // Learner Watch-Only entry (initially muted, zero mic/camera permission required!)
  const handleWatchOnly = async () => {
    setErrorMsg('');
    if (!isAuthenticated) {
      setErrorMsg('Please sign in through the portal to join live classes.');
      return;
    }
    if (removedByTutor && !isStaff) {
      setErrorMsg('You were removed from this live lesson by the tutor.');
      return;
    }
    setJoining(true);
    try {
      localStreamRef.current = null;
      watchOnlyRef.current = true;
      setWatchOnly(true);
      setAudioOnly(true);
      setMicMuted(true);
      setCamOff(true);
      setSpeakerMuted(false);
      inCallRef.current = true;
      setInCall(true);

      await loadTurnConfig(false);
      await upsertVideoPeer(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        audioOnly: true,
        micMuted: true,
        camOff: true,
      });

      peerMetaRef.current.forEach((peer) => {
        if (peer.uid !== userId && userId > peer.uid && (isHostRole(peer.role) || isBroadcastingPeer(peer))) {
          void sendOfferTo(peer);
        }
      });
    } catch {
      setErrorMsg('Could not join live stream. Check your internet connection and tap Join again.');
      await stopAllMediaAndPeers(false);
    } finally {
      setJoining(false);
    }
  };

  // Turn on camera seamlessly from watch-only or voice-only (preserves mic mute state!)
  const handleEnableCamera = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Camera is not supported in this browser. Open in Chrome or Safari.');
      return;
    }
    setErrorMsg('');
    try {
      const camStream = await acquireUserMedia({
        audio: false,
        video: {
          facingMode,
          width: {ideal: 640},
          height: {ideal: 480},
        },
      });
      const videoTrack = camStream.getVideoTracks()[0];
      if (!videoTrack) return;

      const existing = localStreamRef.current;
      let activeStream: MediaStream;
      if (existing) {
        existing.getVideoTracks().forEach((old) => {
          existing.removeTrack(old);
          old.stop();
        });
        existing.addTrack(videoTrack);
        activeStream = existing;
      } else {
        activeStream = new MediaStream([videoTrack]);
        localStreamRef.current = activeStream;
      }

      const hasLiveAudio = activeStream.getAudioTracks().some((t) => t.readyState === 'live');
      const nextMicMuted = hasLiveAudio ? micMutedRef.current : true;

      watchOnlyRef.current = false;
      setWatchOnly(false);
      setAudioOnly(false);
      setCamOff(false);
      setMicMuted(nextMicMuted);
      setLocalStreamVersion((v) => v + 1);

      await Promise.allSettled(
        Array.from(peersRef.current.values()).map((pc) => attachOutgoingTrack(pc, 'video', videoTrack, activeStream)),
      );

      await upsertVideoPeer(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        audioOnly: false,
        micMuted: nextMicMuted,
        camOff: false,
      });
      await renegotiateWithAllPeers();
      // Connect any peers that were skipped while in watch-only mode (prevents UID deadlock)
      peerMetaRef.current.forEach((peer) => {
        if (peer.uid !== userId && userId > peer.uid && !peersRef.current.has(peer.uid)) {
          void sendOfferTo(peer);
        }
      });
    } catch (err) {
      const name = (err as {name?: string})?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('Camera permission was blocked. Allow camera access in your browser address bar.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('No camera found on this device.');
      } else {
        setErrorMsg('Could not turn on camera. Check permissions and try again.');
      }
    }
  };

  // Upgrade allowed student from muted listener → speaking with microphone (preserves active camera!)
  const handleEnableStudentMic = async () => {
    if (!isStaff && (!canSpeakByTutor || forceMutedByTutor)) {
      setErrorMsg('Raise your hand and wait for the tutor to allow you to speak.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microphone is not supported in this browser. Open in Chrome or Safari.');
      return;
    }
    setErrorMsg('');
    try {
      const stream = await acquireUserMedia({
        audio: {echoCancellation: true, noiseSuppression: true},
        video: false,
      });
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) return;

      const existing = localStreamRef.current;
      let activeStream: MediaStream;
      if (existing) {
        existing.getAudioTracks().forEach((old) => {
          existing.removeTrack(old);
          old.stop();
        });
        existing.addTrack(audioTrack);
        activeStream = existing;
      } else {
        activeStream = new MediaStream([audioTrack]);
        localStreamRef.current = activeStream;
      }

      const hasLiveVideo = activeStream.getVideoTracks().some((t) => t.readyState === 'live');
      const nextAudioOnly = !hasLiveVideo;
      const nextCamOff = hasLiveVideo ? camOffRef.current : true;

      watchOnlyRef.current = false;
      setWatchOnly(false);
      setAudioOnly(nextAudioOnly);
      setCamOff(nextCamOff);
      setMicMuted(false);
      setLocalStreamVersion((v) => v + 1);

      await Promise.allSettled(
        Array.from(peersRef.current.values()).map((pc) => attachOutgoingTrack(pc, 'audio', audioTrack, activeStream)),
      );

      await upsertVideoPeer(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        audioOnly: nextAudioOnly,
        micMuted: false,
        camOff: nextCamOff,
      });
      await renegotiateWithAllPeers();
      // Connect any peers that were skipped while in watch-only mode (prevents UID deadlock)
      peerMetaRef.current.forEach((peer) => {
        if (peer.uid !== userId && userId > peer.uid && !peersRef.current.has(peer.uid)) {
          void sendOfferTo(peer);
        }
      });
    } catch {
      setErrorMsg('Microphone permission was blocked. Allow microphone access in your browser address bar.');
    }
  };

  // Teacher Go Live OR Learner Join with Mic/Camera (startMicMuted skips mic permission so learners join quietly)
  const handleStartBroadcast = async (voiceOnly: boolean, startMicMuted = false) => {
    setErrorMsg('');
    setEndedNotice('');
    if (!isAuthenticated) {
      setErrorMsg('Please sign in through the KingsBridge Portal to go live.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Your browser does not support camera/mic here. Please open this page in Chrome or Safari.');
      return;
    }

    setJoining(true);
    try {
      const stream = await acquireUserMedia({
        audio: startMicMuted ? false : {echoCancellation: true, noiseSuppression: true},
        video: voiceOnly
          ? false
          : {
              facingMode,
              width: {ideal: 640},
              height: {ideal: 480},
            },
      });
      localStreamRef.current = stream;
      watchOnlyRef.current = false;
      setWatchOnly(false);
      setAudioOnly(voiceOnly);
      setCamOff(voiceOnly);
      setMicMuted(startMicMuted);
      setLocalStreamVersion((v) => v + 1);
      inCallRef.current = true;
      setInCall(true);

      await loadTurnConfig(false);
      await upsertVideoPeer(roomId, {
        uid: userId,
        name: userName,
        role: userRole,
        audioOnly: voiceOnly,
        micMuted: startMicMuted,
        camOff: voiceOnly,
      });

      if (isStaff) {
        void Promise.resolve(onStartLiveClassRef.current?.()).catch(() => {});
      }

      peerMetaRef.current.forEach((peer) => {
        if (peer.uid !== userId && userId > peer.uid) {
          void sendOfferTo(peer);
        }
      });
    } catch (err) {
      const name = (err as {name?: string})?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          startMicMuted
            ? 'Camera permission was blocked. Allow Camera in your browser address bar, or join initially muted.'
            : 'Camera/mic permission was blocked. Allow Camera & Mic in your browser address bar, or tap Voice Only.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg(
          startMicMuted
            ? 'No camera found on this device. Tap Join Live Class (Initially Muted) instead.'
            : 'No camera found on this device. Tap Voice Only to teach using your microphone.',
        );
      } else {
        setErrorMsg('Could not access camera/microphone. Try Voice Only or open in Chrome/Safari.');
      }
      await stopAllMediaAndPeers(false);
    } finally {
      setJoining(false);
    }
  };

  const handleToggleMic = async () => {
    if (!isStaff && (!canSpeakByTutor || forceMutedByTutor)) {
      setErrorMsg('Your mic is muted by the tutor. Raise your hand to request permission to speak.');
      return;
    }
    const stream = localStreamRef.current;
    if (!stream || stream.getAudioTracks().filter((t) => t.readyState === 'live').length === 0) {
      await handleEnableStudentMic();
      return;
    }
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
    await upsertVideoPeer(roomId, {uid: userId, name: userName, role: userRole, audioOnly, micMuted: nextMuted, camOff}).catch(() => {});
  };

  const handleToggleCam = async () => {
    const stream = localStreamRef.current;
    const videoTracks = stream ? stream.getVideoTracks().filter((t) => t.readyState === 'live') : [];
    if (!stream || videoTracks.length === 0) {
      await handleEnableCamera();
      return;
    }
    const nextOff = !camOff;
    videoTracks.forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
    await upsertVideoPeer(roomId, {uid: userId, name: userName, role: userRole, audioOnly: false, micMuted, camOff: nextOff}).catch(() => {});
  };

  const handleFlipCamera = async () => {
    if (audioOnly || !localStreamRef.current || sharingScreen) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newCamStream = await acquireUserMedia({
        audio: false,
        video: {facingMode: nextFacing, width: {ideal: 640}, height: {ideal: 480}},
      });
      const newTrack = newCamStream.getVideoTracks()[0];
      if (!newTrack) return;

      const oldTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      }
      localStreamRef.current.addTrack(newTrack);

      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) void sender.replaceTrack(newTrack);
      });

      setFacingMode(nextFacing);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    } catch {
      setErrorMsg('Could not switch camera on this device.');
    }
  };

  const handleToggleScreenShare = async () => {
    if (sharingScreen) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          void sender.replaceTrack(camTrack);
        }
      });
      setSharingScreen(false);
      if (audioOnly && !camTrack) {
        setCamOff(true);
        await upsertVideoPeer(roomId, {uid: userId, name: userName, role: userRole, audioOnly, micMuted, camOff: true}).catch(() => {});
      }
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      await renegotiateWithAllPeers();
      return;
    }

    if (!navigator.mediaDevices || !('getDisplayMedia' in navigator.mediaDevices)) {
      setErrorMsg('Screen sharing works on desktop browsers. On a phone, tap Flip Camera to show your notebook or board.');
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({video: true});
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;
      screenStreamRef.current = screenStream;
      let needsRenegotiation = false;
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          void sender.replaceTrack(screenTrack);
        } else {
          pc.addTrack(screenTrack, screenStream);
          needsRenegotiation = true;
        }
      });
      screenTrack.onended = () => {
        void handleToggleScreenShare();
      };
      setSharingScreen(true);
      setCamOff(false);
      await upsertVideoPeer(roomId, {uid: userId, name: userName, role: userRole, audioOnly: false, micMuted, camOff: false}).catch(() => {});
      if (needsRenegotiation || peersRef.current.size > 0) {
        await renegotiateWithAllPeers();
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = screenStream;
    } catch {
      // User canceled picker
    }
  };

  const handleReconnect = () => {
    setErrorMsg('');
    void loadTurnConfig(true).then((cfg) => {
      const turnReady = cfg.turnConfigured;
      peerMetaRef.current.forEach((peer) => {
        if (peer.uid === userId) return;
        if (watchOnlyRef.current && !isHostRole(peer.role) && !isBroadcastingPeer(peer)) return;
        const wasRelay = peerModeRef.current.get(peer.uid) === 'relay';
        const prevState = peerStatesRef.current.get(peer.uid);
        const nextMode: 'all' | 'relay' = turnReady && prevState === 'failed' && !wasRelay ? 'relay' : 'all';
        closePeer(peer.uid, true);
        retryCountRef.current.set(peer.uid, 0);
        peerModeRef.current.set(peer.uid, nextMode);
        void sendOfferTo(peer, nextMode);
      });
    });
  };

  const liveBroadcasters = waitingPeers
    .filter((p) => isBroadcastingPeer(p))
    .sort((a, b) => Number(isHostRole(b.role)) - Number(isHostRole(a.role)));
  const viewerCount = waitingPeers.filter((p) => !isBroadcastingPeer(p)).length;
  const hasLiveBroadcaster = liveBroadcasters.length > 0;
  const connectedPeers = remoteTiles.filter((t) => t.connState === 'connected');
  const connectedCount = connectedPeers.length;
  const connectingCount = remoteTiles.filter(
    (t) => t.connState === 'connecting' || t.connState === 'reconnecting' || t.connState === 'disconnected',
  ).length;
  const failedCount = remoteTiles.filter((t) => t.connState === 'failed').length;
  const usingRelay = connectedPeers.some((t) => t.iceTransport === 'relay');
  const hasVerifiedLocalMedia =
    !audioOnly && !camOff
      ? Boolean(
          localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live') ||
            screenStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'),
        )
      : !micMuted && Boolean(localStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live'));

  useEffect(() => {
    onCallStateChange?.({
      inCall,
      watchOnly,
      micMuted,
      speakerMuted,
      hasLiveBroadcaster,
      connectedCount,
      connectingCount,
      failedCount,
      usingRelay,
    });
  }, [
    connectedCount,
    connectingCount,
    failedCount,
    hasLiveBroadcaster,
    inCall,
    micMuted,
    onCallStateChange,
    speakerMuted,
    usingRelay,
    watchOnly,
  ]);

  const hasLiveLocalAudio = Boolean(
    localStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live'),
  );
  // Always keep connected host/staff tiles and any peer with live audio/video mounted so sound never disconnects
  const activeRemoteTiles = remoteTiles.filter(
    (t) => t.isBroadcasting || t.isHost || t.hasLiveAudioTrack || t.hasLiveVideoTrack,
  );
  const featuredHostTile =
    remoteTiles.find((t) => t.isHost && t.isBroadcasting) ||
    remoteTiles.find((t) => t.isHost) ||
    remoteTiles.find((t) => t.isBroadcasting) ||
    remoteTiles[0];
  // Learners keep the teacher on the big main stage even when the learner turns on their own camera
  const showRemoteAsMainStage = Boolean(
    inCall && !watchOnly && featuredHostTile && (!isStaff || audioOnly),
  );
  const gridTiles = showRemoteAsMainStage
    ? activeRemoteTiles.filter((t) => t.uid !== featuredHostTile?.uid)
    : activeRemoteTiles;
  const watchOnlyExtraTiles = activeRemoteTiles.filter((t) => t.uid !== featuredHostTile?.uid);

  const liveParams = new URLSearchParams({
    view: 'live',
    room: roomId,
    subject,
    title: courseTitle,
  });
  const liveInviteUrl = `${window.location.origin}${window.location.pathname}?${liveParams.toString()}`;
  const whatsappInviteUrl = buildWhatsAppUrl(
    `LIVE NOW at KingsBridge Tuition Center — ${subject} (${courseTitle})!\nTap to join the live class:\n${liveInviteUrl}`,
  );

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(
        `LIVE NOW — KingsBridge ${subject} (${courseTitle})\nJoin live: ${liveInviteUrl}`,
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
      <div className="px-3 sm:px-4 py-2.5 bg-[#0D1713] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-white/85">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {inCall && !watchOnly && isStaff ? (
            connectedCount > 0 && hasVerifiedLocalMedia ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#B42318] text-white rounded whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                Live
              </span>
            ) : failedCount > 0 && connectedCount === 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#7A271A] text-white rounded whitespace-nowrap">
                Connection Failed
              </span>
            ) : connectingCount > 0 && connectedCount === 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#9C7125] text-white rounded whitespace-nowrap">
                Connecting
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded whitespace-nowrap">
                {hasVerifiedLocalMedia ? 'Ready · Waiting' : 'Paused / Muted'}
              </span>
            )
          ) : inCall ? (
            connectedCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[#6CE9A6]" />
                Connected{usingRelay ? ' · Relay' : ''}
              </span>
            ) : failedCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#7A271A] text-white rounded whitespace-nowrap">
                Not Connected
              </span>
            ) : connectingCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#9C7125] text-white rounded whitespace-nowrap">
                Connecting
              </span>
            ) : null
          ) : liveBroadcasters.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase bg-[#B42318] text-white rounded whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              Live Now
            </span>
          ) : null}
          <span className="font-semibold text-white whitespace-nowrap">{subject}</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-white/75 whitespace-nowrap">
            <Eye className="w-3 h-3" />
            {inCall
              ? remoteTiles.length > 0
                ? `${connectedCount}/${remoteTiles.length} connected`
                : '0 connected'
              : `${viewerCount} watching`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
              showDiagnostics ? 'bg-[#0F4C3A] text-white' : 'text-white/90 bg-white/10 hover:bg-white/20'
            }`}
          >
            <Activity className="w-3 h-3" />
            Diagnostics
          </button>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white/90 bg-white/10 hover:bg-white/20 rounded cursor-pointer whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3 h-3 text-[#6CE9A6]" /> : <Copy className="w-3 h-3" />}
            {copiedLink ? 'Copied!' : 'Copy Invite'}
          </button>
          <a
            href={whatsappInviteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-[#0F4C3A] hover:bg-[#14634C] rounded whitespace-nowrap"
          >
            WhatsApp
          </a>
        </div>
      </div>

      {showDiagnostics && (
        <div className="px-4 py-3 bg-[#09110E] border-b border-white/10 text-[11px] text-white/85 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold uppercase tracking-wide text-white/70">TURN Server:</span>
              {turnConfig.turnConfigured ? (
                <span className="px-1.5 py-0.5 rounded bg-[#0F4C3A] text-[#6CE9A6] font-semibold">
                  Active ({turnConfig.provider})
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-[#7A271A] text-[#FDA29B] font-semibold">
                  Not Configured (STUN Only)
                </span>
              )}
              {turnConfig.turnConfigured && (
                <span className="text-white/65">
                  UDP: {turnConfig.transports.udp ? 'Yes' : 'No'} · TCP: {turnConfig.transports.tcp ? 'Yes' : 'No'} · TLS:{' '}
                  {turnConfig.transports.tls ? 'Yes' : 'No'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleReconnect}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh TURN &amp; Reconnect
            </button>
          </div>
          {!turnConfig.turnConfigured && turnConfig.message && (
            <p className="text-[#FDA29B]/90">{turnConfig.message}</p>
          )}
          <div className="border-t border-white/10 pt-2 space-y-1.5">
            <p className="font-semibold uppercase tracking-wide text-white/60">
              Signaling vs Media Status ({remoteTiles.length} peer{remoteTiles.length === 1 ? '' : 's'})
            </p>
            {remoteTiles.length === 0 ? (
              <p className="text-white/55">No other participants are currently in this video room.</p>
            ) : (
              remoteTiles.map((t) => {
                const route =
                  t.connState === 'connected'
                    ? `${t.iceTransport === 'relay' ? 'Relay' : 'Direct'}${t.iceProtocol ? ` (${t.iceProtocol.toUpperCase()})` : ''}`
                    : 'Not established';
                const gatherSummary = t.gatherReport
                  ? `host:${t.gatherReport.host} srflx:${t.gatherReport.srflx} relay:${t.gatherReport.relay}${t.gatherReport.relayProtocols.length ? ` [${t.gatherReport.relayProtocols.join('/')}]` : ''}`
                  : 'pending';
                const signalingOk = t.signalingStage === 'answer-received' || t.signalingStage === 'answer-sent';
                const mediaOk = t.connState === 'connected';
                return (
                  <div
                    key={t.uid}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-white/5 border border-white/10"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{t.name}</span>
                        <span className={signalingOk ? 'text-[#6CE9A6]' : 'text-[#FEC84B]'}>
                          Signaling: {t.signalingStage || 'presence-only'}
                        </span>
                        <span className={mediaOk ? 'text-[#6CE9A6]' : 'text-[#FDA29B]'}>
                          Media: {mediaOk ? `Connected (${route})` : `${t.rawIceState || t.connState}`}
                        </span>
                      </div>
                      <p className="text-white/55">
                        Candidates: {gatherSummary} · Tracks: audio {t.hasLiveAudioTrack ? 'live' : 'none'}, video{' '}
                        {t.hasLiveVideoTrack ? 'live' : 'none'}
                      </p>
                    </div>
                    {!mediaOk && signalingOk && (
                      <span className="px-1.5 py-0.5 rounded bg-[#7A271A]/70 text-[#FDA29B] text-[10px] font-semibold">
                        Signaling OK · Media Blocked
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {inCall && failedCount > 0 && connectedCount === 0 && (
        <div className="px-4 py-2.5 bg-kb-danger-soft border-b border-[#B42318]/30 text-xs font-medium text-kb-danger-dark flex flex-wrap items-center justify-between gap-2">
          <span>
            {turnConfig.turnConfigured
              ? 'Audio/video could not connect after direct and TURN relay retries. Open Diagnostics to check candidate gathering.'
              : 'Signaling works, but mobile media could not connect without a server-side TURN relay. Open Diagnostics for details.'}
          </span>
          <button
            type="button"
            onClick={handleReconnect}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#B42318] text-white rounded hover:bg-[#912018] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            Retry Connection
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-2.5 bg-kb-danger-soft border-b border-[#B42318]/30 text-xs font-medium text-kb-danger-text">
          {errorMsg}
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
            <div
              className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${
                isStaff || liveBroadcasters.length > 0 ? 'bg-kb-danger-soft text-kb-danger-text' : 'bg-kb-emerald-soft text-kb-emerald-text'
              }`}
            >
              {isStaff || liveBroadcasters.length > 0 ? <Radio className="w-7 h-7" /> : <Video className="w-7 h-7" />}
            </div>

            {!isAuthenticated ? (
              <>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#B42318] text-white rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    Live Class Link
                  </div>
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">Join {subject} Live</h2>
                  <p className="text-sm text-kb-muted">
                    Sign in to enter <strong className="text-kb-ink">{courseTitle}</strong> directly and watch your tutor live.
                  </p>
                </div>
                <div className="space-y-2.5 pt-1">
                  {onSignIn ? (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] cursor-pointer"
                    >
                      <Video className="w-4 h-4" />
                      Sign In &amp; Join Live Class
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-kb-muted leading-relaxed">
                  After signing in, you will stay right here in this live room — no need to search on the home page.
                </p>
              </>
            ) : liveBroadcasters.length > 0 ? (
              <>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-[#B42318] text-white rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    Live Now
                  </div>
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">Join {subject} Live</h2>
                  <p className="text-sm font-medium text-kb-emerald-text">
                    {liveBroadcasters[0].name} is live right now! Tap below to watch and listen.
                  </p>
                </div>
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleWatchOnly()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    {joining ? 'Joining Live Class...' : 'Join Live Class (Initially Muted)'}
                  </button>
                  {isStaff ? (
                    <>
                      <button
                        type="button"
                        disabled={joining}
                        onClick={() => void handleStartBroadcast(false)}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-emerald-border/30 text-kb-emerald-text bg-kb-canvas rounded-lg hover:bg-kb-emerald-soft disabled:opacity-60 cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        Join With Mic &amp; Camera
                      </button>
                      <button
                        type="button"
                        disabled={joining}
                        onClick={() => void handleStartBroadcast(true)}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-border text-kb-ink bg-kb-canvas rounded-lg hover:bg-kb-subtle disabled:opacity-60 cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                        Join With Mic (Voice Only)
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={joining}
                      onClick={() => void handleStartBroadcast(false, true)}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-emerald-border/30 text-kb-emerald-text bg-kb-canvas rounded-lg hover:bg-kb-emerald-soft disabled:opacity-60 cursor-pointer"
                    >
                      <Video className="w-4 h-4" />
                      Join With Camera (Mic Muted)
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-kb-muted leading-relaxed">
                  {isStaff
                    ? 'Join as a muted listener or with your mic/camera active.'
                    : 'Your mic joins muted automatically so the lesson stays quiet. You can turn your camera on anytime and speak once your tutor allows.'}
                </p>
              </>
            ) : isStaff ? (
              <>
                <div className="space-y-1.5">
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">Go Live — {subject}</h2>
                  <p className="text-sm text-kb-muted">
                    Start your live lesson straight inside the portal so students can <strong className="text-kb-ink">see and hear you live</strong>.
                  </p>
                </div>
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleStartBroadcast(false)}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#B42318] text-white rounded-lg hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                  >
                    <Radio className="w-4 h-4" />
                    {joining ? 'Starting Live Broadcast...' : 'Go Live Now (Camera & Mic)'}
                  </button>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleStartBroadcast(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-emerald-border/30 text-kb-emerald-text bg-kb-canvas rounded-lg hover:bg-kb-emerald-soft disabled:opacity-60 cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    Go Live — Voice Only (Saves Data)
                  </button>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleWatchOnly()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-border text-kb-ink bg-kb-canvas rounded-lg hover:bg-kb-subtle disabled:opacity-60 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    Join to Watch &amp; Listen (No Camera/Mic)
                  </button>
                </div>
                <p className="text-[11px] text-kb-muted leading-relaxed">
                  Tip: Tap <strong>Join to Watch &amp; Listen</strong> if you only want to observe without turning on your camera or mic.
                </p>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <h2 className="font-serif text-2xl font-semibold text-kb-ink">Join {subject} Live</h2>
                  <p className="text-sm text-kb-muted">
                    Tap below to enter the live room muted — your tutor&apos;s video and voice appear automatically when the lesson starts.
                  </p>
                </div>
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleWatchOnly()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-[#0F4C3A] text-white rounded-lg hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    {joining ? 'Joining Live Class...' : 'Join Live Class (Initially Muted)'}
                  </button>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleStartBroadcast(false, true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold border border-kb-emerald-border/30 text-kb-emerald-text bg-kb-canvas rounded-lg hover:bg-kb-emerald-soft disabled:opacity-60 cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                    Join With Camera (Mic Muted)
                  </button>
                </div>
                <p className="text-[11px] text-kb-muted leading-relaxed">
                  Students join with mic muted automatically. You can turn your camera on anytime, raise your hand, and unmute once the tutor allows you to speak.
                </p>
              </>
            )}
          </div>
        </div>
      ) : watchOnly ? (
        /* Learner Watch-Only / Muted View: Big featured teacher stage */
        <div className="flex-1 flex flex-col justify-between p-3 sm:p-4 gap-3">
          {!isStaff && canSpeakByTutor && !forceMutedByTutor && (
            <div className="px-4 py-2.5 rounded-lg bg-[#0F4C3A] border border-[#6CE9A6]/40 text-white text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Your tutor allowed you to speak! Tap Unmute to turn on your microphone.
              </span>
              <button
                type="button"
                onClick={() => void handleEnableStudentMic()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-[#0F4C3A] rounded-md hover:bg-[#E8F0ED] cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Unmute to Talk
              </button>
            </div>
          )}
          {featuredHostTile ? (
            <RemoteVideoTile tile={featuredHostTile} speakerMuted={speakerMuted} isFeatured />
          ) : (
            <div className="flex-1 min-h-[300px] bg-[#0D1713] border border-white/10 rounded-lg flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#0F4C3A]/40 border border-white/15 flex items-center justify-center text-white/80">
                <Radio className="w-6 h-6 animate-pulse" />
              </div>
              <p className="font-serif text-lg text-white">Waiting for your tutor to go live...</p>
              <p className="text-xs text-white/65 max-w-sm">
                Stay on this screen — as soon as your tutor taps <strong>Go Live Now</strong>, their video and voice will start automatically here.
              </p>
            </div>
          )}
          {watchOnlyExtraTiles.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {watchOnlyExtraTiles.map((tile) => (
                <RemoteVideoTile key={tile.uid} tile={tile} speakerMuted={speakerMuted} />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setSpeakerMuted((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                speakerMuted ? 'bg-[#B42318] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {speakerMuted ? 'Unmute Sound' : 'Sound On'}
            </button>
            {onToggleHand && !isStaff && (
              <button
                type="button"
                onClick={onToggleHand}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  handRaised ? 'bg-[#9C7125] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Hand className="w-4 h-4" />
                {handRaised ? 'Lower Hand' : 'Raise Hand'}
              </button>
            )}
            {!isStaff && canSpeakByTutor && !forceMutedByTutor && (
              <button
                type="button"
                onClick={() => void handleEnableStudentMic()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white hover:bg-[#14634C] rounded-lg cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Unmute to Talk
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleEnableCamera()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white/15 text-white hover:bg-white/25 rounded-lg cursor-pointer"
            >
              <Video className="w-4 h-4" />
              Turn Cam On
            </button>
            <button
              type="button"
              onClick={handleReconnect}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 text-white hover:bg-white/25 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reconnect
            </button>
            <button
              type="button"
              onClick={() => void stopAllMediaAndPeers(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018] rounded-lg cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              Leave Class
            </button>
          </div>
        </div>
      ) : (
        /* Teacher Broadcasting View (or learner/staff speaking with mic) */
        <div className="flex-1 flex flex-col justify-between p-3 sm:p-4 gap-3">
          <div className="flex-1 flex flex-col gap-3">
            {!isStaff && canSpeakByTutor && !forceMutedByTutor && !hasLiveLocalAudio && (
              <div className="px-4 py-2.5 rounded-lg bg-[#0F4C3A] border border-[#6CE9A6]/40 text-white text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Your tutor allowed you to speak! Tap Unmute to turn on your microphone.
                </span>
                <button
                  type="button"
                  onClick={() => void handleEnableStudentMic()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-[#0F4C3A] rounded-md hover:bg-[#E8F0ED] cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Unmute to Talk
                </button>
              </div>
            )}
            {showRemoteAsMainStage && featuredHostTile ? (
              <div className="relative flex-1 flex flex-col">
                <RemoteVideoTile tile={featuredHostTile} speakerMuted={speakerMuted} isFeatured />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0D1713] border border-white/10 text-xs text-white/85">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        featuredHostTile.connState !== 'connected'
                          ? featuredHostTile.connState === 'failed'
                            ? 'bg-[#B42318]'
                            : 'bg-[#F79009] animate-pulse'
                          : micMuted && camOff
                            ? 'bg-[#FDA29B]'
                            : 'bg-[#6CE9A6] animate-pulse'
                      }`}
                    />
                    {featuredHostTile.connState !== 'connected'
                      ? featuredHostTile.connState === 'failed'
                        ? `Not connected to ${featuredHostTile.name} — tap Reconnect`
                        : `Connecting to ${featuredHostTile.name}...`
                      : !audioOnly && !camOff
                        ? micMuted
                          ? 'Your camera is ON (mic muted)'
                          : `Your camera & mic are ON — ${featuredHostTile.name} can see and hear you`
                        : micMuted
                          ? 'Your mic is muted'
                          : `You are on Mic — ${featuredHostTile.name} can hear you`}
                  </span>
                  <span className="text-[11px] text-white/60">
                    {connectedCount}/{remoteTiles.length} connected
                  </span>
                </div>
              </div>
            ) : (
              /* Big Local Broadcast Stage */
              <div className="relative bg-[#0D1713] border border-[#B42318]/60 rounded-lg overflow-hidden min-h-[280px] sm:min-h-[380px] flex-1 flex items-center justify-center">
                {!audioOnly && !camOff ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-contain bg-black ${facingMode === 'user' && !sharingScreen ? 'scale-x-[-1]' : ''}`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-white/80 p-6 text-center">
                    <div className="w-16 h-16 rounded-full bg-[#0F4C3A] border border-white/20 flex items-center justify-center font-serif text-2xl font-semibold text-white">
                      {userName.trim().slice(0, 1).toUpperCase() || 'T'}
                    </div>
                    <p className="text-sm font-medium text-white/90">
                      {audioOnly ? 'Voice Broadcast Ready' : 'Camera Paused'}
                    </p>
                  </div>
                )}
                <div className="absolute top-2.5 left-2.5 flex items-center gap-2">
                  {connectedCount > 0 && hasVerifiedLocalMedia ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide bg-[#B42318] text-white rounded">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      {isStaff ? 'You are Live' : 'On Mic'}
                    </span>
                  ) : failedCount > 0 && connectedCount === 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide bg-[#7A271A] text-white rounded">
                      Not Connected
                    </span>
                  ) : connectingCount > 0 && connectedCount === 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide bg-[#9C7125] text-white rounded">
                      Connecting...
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide bg-[#0F4C3A] text-white rounded">
                      {isStaff ? 'Ready · Waiting' : 'Waiting'}
                    </span>
                  )}
                  <span className="px-2 py-1 text-[11px] font-medium bg-black/65 text-white rounded">
                    {remoteTiles.length > 0
                      ? `${connectedCount}/${remoteTiles.length} connected`
                      : '0 connected'}
                  </span>
                </div>
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 text-[11px] font-medium bg-black/65 text-white rounded truncate">
                    {userName} · {sharingScreen ? 'Sharing Screen' : facingMode === 'environment' ? 'Back Camera (Board/Book)' : 'Front Camera'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 text-white/90">
                    {micMuted ? <MicOff className="w-3 h-3 text-[#FDA29B]" /> : <Mic className="w-3 h-3 text-[#6CE9A6]" />}
                  </span>
                </div>
              </div>
            )}

            {/* Everyone actively speaking or on camera (plus learner self-view when teacher is featured!) */}
            {(gridTiles.length > 0 || (showRemoteAsMainStage && !audioOnly && !camOff)) && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {showRemoteAsMainStage && !audioOnly && !camOff && (
                  <div className="relative bg-[#0D1713] border border-kb-emerald-border rounded-lg overflow-hidden aspect-video flex items-center justify-center">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full h-full object-contain bg-black ${facingMode === 'user' && !sharingScreen ? 'scale-x-[-1]' : ''}`}
                    />
                    <div className="absolute top-1.5 left-1.5">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase bg-[#0F4C3A] text-white rounded">
                        You
                      </span>
                    </div>
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
                      <span className="px-1.5 py-0.5 text-[10px] font-medium bg-black/65 text-white rounded truncate">
                        {sharingScreen ? 'Your Screen' : 'Your Camera'}
                      </span>
                      <span className="inline-flex items-center px-1 py-0.5 rounded bg-black/65 text-white/90">
                        {micMuted ? <MicOff className="w-3 h-3 text-[#FDA29B]" /> : <Mic className="w-3 h-3 text-[#6CE9A6]" />}
                      </span>
                    </div>
                  </div>
                )}
                {gridTiles.map((tile) => (
                  <RemoteVideoTile key={tile.uid} tile={tile} speakerMuted={speakerMuted} />
                ))}
              </div>
            )}

            {remoteTiles.length === 0 && (
              <p className="text-center text-xs text-white/75">
                Broadcast room is ready — no learners connected yet. Tap <strong>WhatsApp</strong> above to invite learners to room{' '}
                <span className="font-mono text-white">{roomId}</span>.
              </p>
            )}
          </div>

          {/* Broadcast Controls */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setSpeakerMuted((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                speakerMuted ? 'bg-[#B42318] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{speakerMuted ? 'Unmute Sound' : 'Sound On'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleMic()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                micMuted ? 'bg-[#B42318] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {micMuted ? 'Unmute Mic' : 'Mute Mic'}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleCam()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                audioOnly || camOff ? 'bg-[#B42318] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {audioOnly || camOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              {audioOnly || camOff ? 'Turn Cam On' : 'Pause Cam'}
            </button>
            {!audioOnly && !camOff && !sharingScreen && (
              <button
                type="button"
                onClick={() => void handleFlipCamera()}
                title="Switch Front/Back Camera (show notebook or board)"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 text-white hover:bg-white/25 rounded-lg cursor-pointer"
              >
                <SwitchCamera className="w-4 h-4" />
                Flip
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleToggleScreenShare()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                sharingScreen ? 'bg-[#0F4C3A] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <MonitorUp className="w-4 h-4" />
              <span className="hidden sm:inline">{sharingScreen ? 'Stop Sharing' : 'Share Screen'}</span>
            </button>

            {isStaff && (
              <button
                type="button"
                onClick={() => setShowParticipantsBar((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  showParticipantsBar ? 'bg-[#0F4C3A] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Users className="w-4 h-4" />
                <span className="hidden sm:inline">
                  Participants ({moderationParticipants.filter((p) => p.userId !== userId).length})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleReconnect}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 text-white hover:bg-white/25 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span className="hidden sm:inline">Reconnect</span>
            </button>

            <button
              type="button"
              onClick={() => void stopAllMediaAndPeers(true, isStaff)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018] rounded-lg cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              {isStaff ? 'End Live Class' : 'Leave Call'}
            </button>
          </div>

          {isStaff && showParticipantsBar && (
            <div className="bg-[#0D1713] border border-white/10 rounded-lg p-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/65">
                Participants &amp; Controls ({moderationParticipants.filter((p) => p.userId !== userId).length})
              </p>
              {moderationParticipants.filter((p) => p.userId !== userId).length === 0 ? (
                <p className="text-xs text-white/55">No students have joined this room yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {moderationParticipants
                    .filter((p) => p.userId !== userId)
                    .map((p) => {
                      const peerIsHost = isHostRole(p.role);
                      return (
                        <div key={p.userId} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-white truncate">{p.name}</span>
                            <span className="text-white/50 text-[11px]">{p.role}</span>
                            {p.handRaised && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#9C7125] text-white rounded">
                                Hand Raised
                              </span>
                            )}
                            {!peerIsHost && p.canSpeak && !p.forceMuted && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#0F4C3A] text-[#6CE9A6] rounded">
                                Allowed to Speak
                              </span>
                            )}
                          </div>
                          {!peerIsHost && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              {onAllowSpeak && !p.canSpeak && (
                                <button
                                  type="button"
                                  onClick={() => onAllowSpeak(p.userId, true)}
                                  className="px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#14634C] cursor-pointer"
                                >
                                  Allow Speak
                                </button>
                              )}
                              {onMuteParticipant && p.canSpeak && !p.forceMuted && (
                                <button
                                  type="button"
                                  onClick={() => onMuteParticipant(p.userId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white/15 text-white rounded hover:bg-white/25 cursor-pointer"
                                >
                                  <MicOff className="w-3 h-3" />
                                  Mute
                                </button>
                              )}
                              {onRemoveParticipant && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveParticipant(p.userId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#B42318]/80 text-white rounded hover:bg-[#B42318] cursor-pointer"
                                >
                                  <UserX className="w-3 h-3" />
                                  Remove
                                </button>
                              )}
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
    </div>
  );
}
