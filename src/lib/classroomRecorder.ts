export type RecordingBoardTheme = 'whiteboard' | 'chalkboard' | 'grid';

export interface RecordingBoardSnapshot {
  stageMode: 'whiteboard' | 'video';
  canvas: HTMLCanvasElement | null;
  pdfImageUrl: string | null;
  pdfWidth: number;
  pdfHeight: number;
  boardTitle: string;
  boardPageNumber: number;
  boardTotalPages: number;
  boardTheme: RecordingBoardTheme;
}

export interface RecordingVideoSource {
  key: string;
  label: string;
  isScreen: boolean;
  isHost: boolean;
  isLocal: boolean;
  track: MediaStreamTrack;
}

export interface RecordingAudioSource {
  key: string;
  track: MediaStreamTrack;
  isLocal: boolean;
}

export interface RecordingSourcesSnapshot {
  subject: string;
  courseTitle: string;
  videoSources: RecordingVideoSource[];
  audioSources: RecordingAudioSource[];
  board: RecordingBoardSnapshot;
}

export interface RecordingFormatInfo {
  supported: boolean;
  mimeType: string;
  extension: 'webm' | 'mp4';
  label: string;
  isIos: boolean;
  isMobile: boolean;
  reason?: string;
}

export interface RecordingResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
  downloadTriggered: boolean;
  objectUrl: string;
}

interface AttachedAudioEntry {
  trackId: string;
  track: MediaStreamTrack;
  sourceNode: MediaStreamAudioSourceNode;
  gainNode: GainNode;
}

interface AttachedVideoEntry {
  trackId: string;
  track: MediaStreamTrack;
  videoEl: HTMLVideoElement;
}

function detectDeviceInfo(): {isIos: boolean; isMobile: boolean} {
  if (typeof navigator === 'undefined') {
    return {isIos: false, isMobile: false};
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const isMobile = isIos || /Android|Mobile|Silk/i.test(ua);
  return {isIos, isMobile};
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

export function detectRecordingFormat(): RecordingFormatInfo {
  const {isIos, isMobile} = detectDeviceInfo();

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      supported: false,
      mimeType: '',
      extension: 'webm',
      label: 'Unavailable',
      isIos,
      isMobile,
      reason: 'Recording is only available in a web browser.',
    };
  }

  if (typeof MediaRecorder === 'undefined') {
    return {
      supported: false,
      mimeType: '',
      extension: isIos ? 'mp4' : 'webm',
      label: 'Not supported',
      isIos,
      isMobile,
      reason:
        'This browser does not support MediaRecorder. Update Chrome or Safari, or record from a laptop/desktop browser.',
    };
  }

  const probeCanvas = document.createElement('canvas');
  if (typeof probeCanvas.captureStream !== 'function') {
    return {
      supported: false,
      mimeType: '',
      extension: isIos ? 'mp4' : 'webm',
      label: 'Not supported',
      isIos,
      isMobile,
      reason:
        'This browser cannot capture canvas video streams for recording. Please use a modern version of Chrome, Edge, Firefox, or Safari.',
    };
  }

  if (!getAudioContextCtor()) {
    return {
      supported: false,
      mimeType: '',
      extension: isIos ? 'mp4' : 'webm',
      label: 'Not supported',
      isIos,
      isMobile,
      reason: 'This browser does not support Web Audio mixing required for classroom recording.',
    };
  }

  const candidates: Array<{mimeType: string; extension: 'webm' | 'mp4'; label: string}> = isIos
    ? [
        {mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264 / AAC)'},
        {mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264 / AAC)'},
        {mimeType: 'video/mp4', extension: 'mp4', label: 'MP4'},
        {mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM (VP8 / Opus)'},
        {mimeType: 'video/webm', extension: 'webm', label: 'WebM'},
      ]
    : [
        {mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WebM (VP9 / Opus)'},
        {mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM (VP8 / Opus)'},
        {mimeType: 'video/webm', extension: 'webm', label: 'WebM'},
        {mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264 / AAC)'},
        {mimeType: 'video/mp4', extension: 'mp4', label: 'MP4'},
      ];

  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return {
          supported: true,
          mimeType: candidate.mimeType,
          extension: candidate.extension,
          label: candidate.label,
          isIos,
          isMobile,
        };
      }
    } catch {
      // Ignore MIME check errors and continue probing
    }
  }

  return {
    supported: false,
    mimeType: '',
    extension: isIos ? 'mp4' : 'webm',
    label: 'No supported format',
    isIos,
    isMobile,
    reason:
      'No supported video recording format (MP4 or WebM) was found on this device. Please use Chrome, Edge, Firefox, or a newer version of Safari.',
  };
}

export function buildRecordingFilename(
  subject: string,
  courseTitle: string,
  extension: 'webm' | 'mp4',
  date = new Date(),
): string {
  const slug = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
  const subj = slug(subject) || 'class';
  const course = slug(courseTitle);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  const label = course && course !== subj ? `${subj}-${course}` : subj;
  return `kingsbridge-${label}-${stamp}.${extension}`;
}

export function formatRecordingDuration(durationMs: number): string {
  const totalSec = Math.max(0, Math.floor(durationMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatRecordingBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function triggerBlobDownload(
  blob: Blob,
  filename: string,
): {ok: boolean; objectUrl: string} {
  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return {ok: true, objectUrl};
  } catch {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
    return {ok: false, objectUrl: ''};
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
): {dx: number; dy: number; dw: number; dh: number} {
  if (srcW <= 0 || srcH <= 0 || w <= 0 || h <= 0) {
    return {dx: x, dy: y, dw: 0, dh: 0};
  }
  const scale = Math.min(w / srcW, h / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(source, dx, dy, dw, dh);
  return {dx, dy, dw, dh};
}

function drawVideoCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return false;
  }
  const srcRatio = video.videoWidth / video.videoHeight;
  const dstRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = video.videoWidth;
  let sh = video.videoHeight;
  if (srcRatio > dstRatio) {
    sw = video.videoHeight * dstRatio;
    sx = (video.videoWidth - sw) / 2;
  } else {
    sh = video.videoWidth / dstRatio;
    sy = (video.videoHeight - sh) / 2;
  }
  ctx.drawImage(video, sx, sy, sw, sh, x, y, w, h);
  return true;
}

export class ClassroomRecorder {
  private readonly getSources: () => RecordingSourcesSnapshot;
  private readonly onError?: (message: string) => void;
  private readonly onDurationWarning?: (message: string) => void;
  private readonly onUnexpectedStop?: (result: RecordingResult | null, error?: string) => void;

  private format: RecordingFormatInfo;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private canvasStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private silentOsc: OscillatorNode | null = null;
  private silentGain: GainNode | null = null;
  private combinedStream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private attachedAudio = new Map<string, AttachedAudioEntry>();
  private attachedVideo = new Map<string, AttachedVideoEntry>();
  private drawTimer: number | null = null;
  private syncTimer: number | null = null;
  private startedAt = 0;
  private warnedDuration = false;
  private active = false;
  private stoppingPromise: Promise<RecordingResult> | null = null;
  private lastError = '';
  private subjectSnapshot = 'class';
  private courseSnapshot = '';
  private pdfImageUrl = '';
  private pdfImageEl: HTMLImageElement | null = null;
  private pdfImageLoaded = false;

  constructor(options: {
    getSources: () => RecordingSourcesSnapshot;
    onError?: (message: string) => void;
    onDurationWarning?: (message: string) => void;
    onUnexpectedStop?: (result: RecordingResult | null, error?: string) => void;
  }) {
    this.getSources = options.getSources;
    this.onError = options.onError;
    this.onDurationWarning = options.onDurationWarning;
    this.onUnexpectedStop = options.onUnexpectedStop;
    this.format = detectRecordingFormat();
  }

  getFormatInfo(): RecordingFormatInfo {
    return this.format;
  }

  isRecording(): boolean {
    return this.active;
  }

  async start(): Promise<RecordingFormatInfo> {
    if (this.active || this.stoppingPromise) {
      throw new Error('A recording is already in progress.');
    }

    const format = detectRecordingFormat();
    this.format = format;
    if (!format.supported) {
      throw new Error(format.reason || 'This device does not support classroom recording.');
    }

    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) {
      throw new Error('Web Audio API is not available on this device.');
    }

    const initial = this.getSources();
    this.subjectSnapshot = initial.subject || 'class';
    this.courseSnapshot = initial.courseTitle || '';
    this.chunks = [];
    this.lastError = '';
    this.warnedDuration = false;

    const width = format.isMobile ? 960 : 1280;
    const height = format.isMobile ? 540 : 720;
    const fps = format.isMobile ? 15 : 20;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize the recording canvas.');
      }
      this.canvas = canvas;
      this.ctx = ctx;

      const audioCtx = new AudioCtx();
      this.audioCtx = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const audioDest = audioCtx.createMediaStreamDestination();
      this.audioDest = audioDest;

      // Silent carrier keeps an active continuous audio track even when all mics are muted
      const silentOsc = audioCtx.createOscillator();
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      silentOsc.connect(silentGain);
      silentGain.connect(audioDest);
      silentOsc.start();
      this.silentOsc = silentOsc;
      this.silentGain = silentGain;

      this.syncSources();
      this.drawFrame();

      const canvasStream = canvas.captureStream(fps);
      this.canvasStream = canvasStream;

      const combinedTracks: MediaStreamTrack[] = [
        ...canvasStream.getVideoTracks(),
        ...audioDest.stream.getAudioTracks(),
      ];
      if (combinedTracks.length === 0) {
        throw new Error('No video or audio tracks could be initialized for recording.');
      }
      const combinedStream = new MediaStream(combinedTracks);
      this.combinedStream = combinedStream;

      const recorderOptions: MediaRecorderOptions = {
        mimeType: format.mimeType,
        videoBitsPerSecond: format.isMobile ? 750_000 : 1_200_000,
        audioBitsPerSecond: 96_000,
      };
      const recorder = new MediaRecorder(combinedStream, recorderOptions);
      this.recorder = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          this.chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        this.lastError = 'Recording failed unexpectedly due to a browser encoder error.';
        this.onError?.(this.lastError);
      };

      recorder.onstop = () => {
        if (!this.stoppingPromise && this.active) {
          const result = this.finalizeRecording();
          this.active = false;
          this.cleanupResources();
          if (result) {
            this.onUnexpectedStop?.(result);
          } else {
            this.onUnexpectedStop?.(
              null,
              this.lastError || 'Recording stopped unexpectedly and produced no playable data.',
            );
          }
        }
      };

      this.startedAt = Date.now();
      this.active = true;
      recorder.start(format.isMobile ? 3000 : 2000);

      this.drawTimer = window.setInterval(() => {
        this.drawFrame();
        this.checkDurationLimit();
      }, Math.round(1000 / fps));

      this.syncTimer = window.setInterval(() => {
        this.syncSources();
      }, 450);

      return format;
    } catch (err) {
      this.active = false;
      this.cleanupResources();
      throw err instanceof Error
        ? err
        : new Error('Could not start classroom recording on this device.');
    }
  }

  private checkDurationLimit(): void {
    if (!this.active || this.warnedDuration) return;
    const elapsedMs = Date.now() - this.startedAt;
    const limitMs = this.format.isMobile ? 25 * 60 * 1000 : 55 * 60 * 1000;
    if (elapsedMs >= limitMs) {
      this.warnedDuration = true;
      this.onDurationWarning?.(
        this.format.isMobile
          ? 'This recording has passed 25 minutes on a mobile device. Consider stopping and saving soon to avoid browser memory limits.'
          : 'This recording has passed 55 minutes. Consider stopping and saving soon to avoid browser memory limits.',
      );
    }
  }

  private syncPdfImage(url: string | null): void {
    const clean = url || '';
    if (clean === this.pdfImageUrl) return;
    this.pdfImageUrl = clean;
    this.pdfImageLoaded = false;
    this.pdfImageEl = null;
    if (!clean) return;
    if (!clean.startsWith('data:image/jpeg;base64,') && !clean.startsWith('data:image/webp;base64,')) {
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (this.pdfImageUrl === clean) {
        this.pdfImageLoaded = true;
      }
    };
    img.onerror = () => {
      if (this.pdfImageUrl === clean) {
        this.pdfImageLoaded = false;
        this.pdfImageEl = null;
      }
    };
    img.src = clean;
    this.pdfImageEl = img;
  }

  syncSources(): void {
    if (!this.active && !this.audioCtx) return;
    const snap = this.getSources();
    this.subjectSnapshot = snap.subject || this.subjectSnapshot;
    this.courseSnapshot = snap.courseTitle || this.courseSnapshot;
    this.syncPdfImage(snap.board.pdfImageUrl);

    // 1. Reconcile audio sources (strictly respecting track.enabled mute state)
    const audioCtx = this.audioCtx;
    const audioDest = this.audioDest;
    if (audioCtx && audioDest) {
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      const nextAudioKeys = new Set<string>();
      for (const src of snap.audioSources) {
        if (!src.track || src.track.kind !== 'audio') continue;
        nextAudioKeys.add(src.key);
        const existing = this.attachedAudio.get(src.key);
        if (existing && existing.trackId === src.track.id) {
          existing.gainNode.gain.value =
            src.track.readyState === 'live' && src.track.enabled ? 1 : 0;
          continue;
        }
        if (existing) {
          this.detachAudio(src.key);
        }
        if (src.track.readyState !== 'live') continue;
        try {
          const mediaStream = new MediaStream([src.track]);
          const sourceNode = audioCtx.createMediaStreamSource(mediaStream);
          const gainNode = audioCtx.createGain();
          gainNode.gain.value = src.track.enabled ? 1 : 0;
          sourceNode.connect(gainNode);
          gainNode.connect(audioDest);
          this.attachedAudio.set(src.key, {
            trackId: src.track.id,
            track: src.track,
            sourceNode,
            gainNode,
          });
        } catch {
          // Skip incompatible track safely without breaking other participants
        }
      }
      for (const key of Array.from(this.attachedAudio.keys())) {
        if (!nextAudioKeys.has(key)) {
          this.detachAudio(key);
        }
      }
    }

    // 2. Reconcile video sources (hidden <video> elements only; never touches visible UI)
    const nextVideoKeys = new Set<string>();
    for (const src of snap.videoSources) {
      if (!src.track || src.track.kind !== 'video') continue;
      nextVideoKeys.add(src.key);
      const existing = this.attachedVideo.get(src.key);
      if (existing && existing.trackId === src.track.id) {
        if (src.track.readyState !== 'live') {
          this.detachVideo(src.key);
        }
        continue;
      }
      if (existing) {
        this.detachVideo(src.key);
      }
      if (src.track.readyState !== 'live') continue;
      const videoEl = document.createElement('video');
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.autoplay = true;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');
      videoEl.srcObject = new MediaStream([src.track]);
      void videoEl.play().catch(() => {});
      this.attachedVideo.set(src.key, {
        trackId: src.track.id,
        track: src.track,
        videoEl,
      });
    }
    for (const key of Array.from(this.attachedVideo.keys())) {
      if (!nextVideoKeys.has(key)) {
        this.detachVideo(key);
      }
    }
  }

  private detachAudio(key: string): void {
    const entry = this.attachedAudio.get(key);
    if (!entry) return;
    this.attachedAudio.delete(key);
    try {
      entry.sourceNode.disconnect();
      entry.gainNode.disconnect();
    } catch {
      // ignore
    }
  }

  private detachVideo(key: string): void {
    const entry = this.attachedVideo.get(key);
    if (!entry) return;
    this.attachedVideo.delete(key);
    try {
      entry.videoEl.pause();
      entry.videoEl.srcObject = null;
    } catch {
      // ignore
    }
  }

  private drawTileBadge(
    ctx: CanvasRenderingContext2D,
    label: string,
    x: number,
    y: number,
    maxW: number,
  ): void {
    ctx.save();
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    const clipped = label.length > 26 ? `${label.slice(0, 25)}…` : label;
    const textW = Math.min(maxW - 12, ctx.measureText(clipped).width + 14);
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    drawRoundedRect(ctx, x, y, textW, 22, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(clipped, x + 7, y + 15);
    ctx.restore();
  }

  private drawPipStrip(
    ctx: CanvasRenderingContext2D,
    sources: RecordingVideoSource[],
    canvasW: number,
    canvasH: number,
  ): void {
    const live = sources
      .filter((s) => !s.isScreen && s.track.readyState === 'live' && s.track.enabled)
      .slice(0, 3);
    if (live.length === 0) return;

    const tileW = Math.round(canvasW * 0.17);
    const tileH = Math.round(tileW * 0.62);
    const gap = 10;
    const pad = 16;

    live.forEach((src, idx) => {
      const entry = this.attachedVideo.get(src.key);
      if (!entry) return;
      const x = canvasW - pad - tileW;
      const y = canvasH - pad - tileH - idx * (tileH + gap);
      ctx.save();
      drawRoundedRect(ctx, x, y, tileW, tileH, 8);
      ctx.fillStyle = '#0D1713';
      ctx.fill();
      ctx.clip();
      const drew = drawVideoCover(ctx, entry.videoEl, x, y, tileW, tileH);
      if (!drew) {
        ctx.fillStyle = '#0F4C3A';
        ctx.fillRect(x, y, tileW, tileH);
      }
      ctx.restore();
      ctx.save();
      drawRoundedRect(ctx, x, y, tileW, tileH, 8);
      ctx.strokeStyle = src.isHost ? '#6CE9A6' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      this.drawTileBadge(ctx, src.label, x + 6, y + tileH - 28, tileW - 12);
    });
  }

  private drawFrame(): void {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const snap = this.getSources();
    this.syncPdfImage(snap.board.pdfImageUrl);

    // Base dark classroom background
    ctx.fillStyle = '#0D1713';
    ctx.fillRect(0, 0, w, h);

    const activeVideos = snap.videoSources.filter((s) => {
      if (s.track.readyState !== 'live' || !s.track.enabled) return false;
      const entry = this.attachedVideo.get(s.key);
      return Boolean(entry && entry.videoEl.readyState >= 2 && entry.videoEl.videoWidth > 0);
    });
    const screenSource = activeVideos.find((s) => s.isScreen);
    const camSources = activeVideos.filter((s) => !s.isScreen);

    // Priority 1: Whiteboard / PDF lesson page when visible
    const hasBoardContent =
      snap.board.stageMode === 'whiteboard' &&
      (Boolean(snap.board.canvas && snap.board.canvas.width > 0 && snap.board.canvas.height > 0) ||
        Boolean(this.pdfImageLoaded && this.pdfImageEl));

    if (hasBoardContent) {
      const boardPad = 14;
      const stageX = boardPad;
      const stageY = 42;
      const stageW = w - boardPad * 2;
      const stageH = h - stageY - boardPad;

      const boardBg =
        snap.board.boardTheme === 'chalkboard' && !this.pdfImageLoaded ? '#192A24' : '#FFFFFF';
      ctx.fillStyle = boardBg;
      drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 8);
      ctx.fill();

      ctx.save();
      drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 8);
      ctx.clip();
      if (this.pdfImageLoaded && this.pdfImageEl) {
        const rect = drawImageContain(
          ctx,
          this.pdfImageEl,
          snap.board.pdfWidth || this.pdfImageEl.naturalWidth,
          snap.board.pdfHeight || this.pdfImageEl.naturalHeight,
          stageX,
          stageY,
          stageW,
          stageH,
        );
        if (snap.board.canvas && snap.board.canvas.width > 0 && snap.board.canvas.height > 0) {
          ctx.drawImage(snap.board.canvas, rect.dx, rect.dy, rect.dw, rect.dh);
        }
      } else if (snap.board.canvas && snap.board.canvas.width > 0 && snap.board.canvas.height > 0) {
        drawImageContain(
          ctx,
          snap.board.canvas,
          snap.board.canvas.width,
          snap.board.canvas.height,
          stageX,
          stageY,
          stageW,
          stageH,
        );
      }
      ctx.restore();

      const boardBadge = snap.board.pdfImageUrl
        ? `${snap.board.boardTitle || 'PDF'} · Page ${snap.board.boardPageNumber}/${snap.board.boardTotalPages}`
        : 'Shared Whiteboard';
      this.drawTileBadge(ctx, boardBadge, stageX + 10, stageY + 10, stageW - 20);
      this.drawPipStrip(ctx, activeVideos, w, h);
    } else if (screenSource) {
      // Priority 2: Active screen share
      const entry = this.attachedVideo.get(screenSource.key);
      if (entry) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        drawImageContain(
          ctx,
          entry.videoEl,
          entry.videoEl.videoWidth,
          entry.videoEl.videoHeight,
          0,
          0,
          w,
          h,
        );
        this.drawTileBadge(ctx, `${screenSource.label} · Screen`, 16, h - 38, w - 32);
      }
      this.drawPipStrip(ctx, camSources, w, h);
    } else if (camSources.length > 0) {
      // Priority 3: Responsive camera grid
      const sorted = [...camSources].sort((a, b) => Number(b.isHost) - Number(a.isHost));
      const count = Math.min(sorted.length, 9);
      const cols = count === 1 ? 1 : count <= 4 ? 2 : 3;
      const rows = Math.ceil(count / cols);
      const gap = 10;
      const pad = 16;
      const topOffset = 46;
      const cellW = (w - pad * 2 - gap * (cols - 1)) / cols;
      const cellH = (h - topOffset - pad - gap * (rows - 1)) / rows;

      sorted.slice(0, count).forEach((src, i) => {
        const entry = this.attachedVideo.get(src.key);
        if (!entry) return;
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + col * (cellW + gap);
        const y = topOffset + row * (cellH + gap);

        ctx.save();
        drawRoundedRect(ctx, x, y, cellW, cellH, 8);
        ctx.fillStyle = '#13201B';
        ctx.fill();
        ctx.clip();
        if (count === 1) {
          drawImageContain(
            ctx,
            entry.videoEl,
            entry.videoEl.videoWidth,
            entry.videoEl.videoHeight,
            x,
            y,
            cellW,
            cellH,
          );
        } else {
          drawVideoCover(ctx, entry.videoEl, x, y, cellW, cellH);
        }
        ctx.restore();
        this.drawTileBadge(ctx, src.label, x + 8, y + cellH - 30, cellW - 16);
      });
    } else {
      // Priority 4: Audio-only branded classroom slate
      ctx.fillStyle = '#0F4C3A';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2 - 28, 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 34px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('K', w / 2, h / 2 - 16);
      ctx.font = '600 28px Georgia, serif';
      ctx.fillText(snap.subject || 'Live Class', w / 2, h / 2 + 54);
      ctx.font = '400 16px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(
        snap.courseTitle || 'Kingsbridge Tuition Center Portal',
        w / 2,
        h / 2 + 84,
      );
      ctx.textAlign = 'left';
    }

    // Subtle REC badge & class label in top bar
    const elapsedLabel = formatRecordingDuration(Date.now() - (this.startedAt || Date.now()));
    const pillText = `REC ${elapsedLabel} · ${snap.subject || 'Live Class'}`;
    ctx.save();
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    const textW = Math.min(w - 40, ctx.measureText(pillText).width + 34);
    ctx.fillStyle = 'rgba(180,35,24,0.92)';
    drawRoundedRect(ctx, 14, 10, textW, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(26, 22, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(pillText, 36, 26);
    ctx.restore();
  }

  private finalizeRecording(): RecordingResult | null {
    const durationMs = Math.max(0, Date.now() - this.startedAt);
    const mimeType = this.recorder?.mimeType || this.format.mimeType || 'video/webm';
    const extension: 'webm' | 'mp4' = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(this.chunks, {type: mimeType});
    this.chunks = [];

    if (!blob || blob.size === 0) {
      return null;
    }

    const filename = buildRecordingFilename(
      this.subjectSnapshot,
      this.courseSnapshot,
      extension,
      new Date(this.startedAt || Date.now()),
    );
    const dl = triggerBlobDownload(blob, filename);
    return {
      blob,
      filename,
      mimeType,
      durationMs,
      sizeBytes: blob.size,
      downloadTriggered: dl.ok,
      objectUrl: dl.objectUrl,
    };
  }

  async stop(): Promise<RecordingResult> {
    if (this.stoppingPromise) {
      return this.stoppingPromise;
    }
    const recorder = this.recorder;
    if (!this.active || !recorder || recorder.state === 'inactive') {
      this.active = false;
      this.cleanupResources();
      throw new Error('No active recording to stop.');
    }

    this.stoppingPromise = new Promise<RecordingResult>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.active = false;
        const result = this.finalizeRecording();
        this.cleanupResources();
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Recording finalization timed out with no saved data.'));
        }
      }, 6000);

      recorder.onstop = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.active = false;
        const result = this.finalizeRecording();
        this.cleanupResources();
        if (result) {
          resolve(result);
        } else {
          reject(
            new Error(
              this.lastError || 'Recording stopped but produced an empty file. Please try again.',
            ),
          );
        }
      };

      try {
        try {
          recorder.requestData();
        } catch {
          // Some browsers throw if called right before stop
        }
        recorder.stop();
      } catch (err) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.active = false;
          this.cleanupResources();
          reject(
            err instanceof Error ? err : new Error('Could not stop the classroom recorder.'),
          );
        }
      }
    }).finally(() => {
      this.stoppingPromise = null;
    });

    return this.stoppingPromise;
  }

  destroy(): void {
    this.active = false;
    this.cleanupResources();
  }

  private cleanupResources(): void {
    if (this.drawTimer !== null) {
      window.clearInterval(this.drawTimer);
      this.drawTimer = null;
    }
    if (this.syncTimer !== null) {
      window.clearInterval(this.syncTimer);
      this.syncTimer = null;
    }

    for (const key of Array.from(this.attachedAudio.keys())) {
      this.detachAudio(key);
    }
    for (const key of Array.from(this.attachedVideo.keys())) {
      this.detachVideo(key);
    }

    try {
      this.silentOsc?.stop();
      this.silentOsc?.disconnect();
      this.silentGain?.disconnect();
    } catch {
      // ignore
    }
    this.silentOsc = null;
    this.silentGain = null;

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.audioDest = null;

    // Stop only the synthetic canvas stream tracks — never touch SFU tracks!
    this.canvasStream?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    this.canvasStream = null;
    this.combinedStream = null;
    this.recorder = null;
    this.canvas = null;
    this.ctx = null;
    this.pdfImageUrl = '';
    this.pdfImageEl = null;
    this.pdfImageLoaded = false;
  }
}
