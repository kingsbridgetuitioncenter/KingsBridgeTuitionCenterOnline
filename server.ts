import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import {fileURLToPath} from 'url';
import express from 'express';
import {WebSocketServer, WebSocket} from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

type DrawTool = 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'text';
type BoardTheme = 'whiteboard' | 'chalkboard' | 'grid';

interface StrokePoint {
  x: number;
  y: number;
}

interface WhiteboardStroke {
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

interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  timestamp: number;
}

interface Participant {
  clientId: string;
  userId: string;
  name: string;
  role: string;
  color: string;
  handRaised: boolean;
  joinedAt: number;
}

interface RoomState {
  roomId: string;
  strokes: WhiteboardStroke[];
  messages: ChatMessage[];
  boardTheme: BoardTheme;
  participants: Map<WebSocket, Participant>;
}

const PARTICIPANT_COLORS = [
  '#0F4C3A',
  '#1D4ED8',
  '#9C7125',
  '#7C3AED',
  '#BE123C',
  '#0369A1',
  '#047857',
];

const rooms = new Map<string, RoomState>();

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return 'kb-general';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'kb-general';
}

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      strokes: [],
      messages: [
        {
          id: `welcome-${roomId}`,
          senderId: 'system',
          senderName: 'KingsBridge Classroom',
          senderRole: 'Host',
          text: 'Live room ready. Use the whiteboard, share your screen in video mode, or post questions here.',
          timestamp: Date.now(),
        },
      ],
      boardTheme: 'whiteboard',
      participants: new Map(),
    };
    rooms.set(roomId, room);
  }
  return room;
}

function broadcast(room: RoomState, payload: unknown, exclude?: WebSocket) {
  const encoded = JSON.stringify(payload);
  for (const ws of room.participants.keys()) {
    if (ws !== exclude && ws.readyState === WebSocket.OPEN) {
      ws.send(encoded);
    }
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function isValidStroke(raw: unknown): raw is WhiteboardStroke {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  const allowedTools: DrawTool[] = ['pen', 'highlighter', 'eraser', 'line', 'rect', 'circle', 'text'];
  return (
    typeof s.id === 'string' &&
    s.id.length > 0 &&
    s.id.length <= 80 &&
    typeof s.tool === 'string' &&
    allowedTools.includes(s.tool as DrawTool) &&
    typeof s.color === 'string' &&
    s.color.length <= 24 &&
    typeof s.width === 'number' &&
    s.width >= 1 &&
    s.width <= 40
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok', activeRooms: rooms.size});
  });

  // In-memory rate limiter for TURN credential requests (per IP, 20 req/min)
  const turnRateBuckets = new Map<string, {count: number; resetAt: number}>();
  const TURN_RATE_LIMIT = 20;
  const TURN_RATE_WINDOW_MS = 60_000;

  const DEFAULT_STUN_SERVERS = [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
    {urls: 'stun:stun.cloudflare.com:3478'},
  ];

  const defaultAllowedOrigins = new Set([
    'https://kingsbridgetuitioncenter.github.io',
  ]);
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  envOrigins.forEach((o) => defaultAllowedOrigins.add(o));

  const isAllowedTurnOrigin = (req: express.Request): string | null => {
    const origin = req.headers.origin;
    if (!origin) return null; // Same-origin or non-CORS request
    const normalized = origin.replace(/\/+$/, '');
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
    if (host && (normalized === `https://${host}` || normalized === `http://${host}`)) {
      return normalized;
    }
    if (defaultAllowedOrigins.has(normalized)) {
      return normalized;
    }
    return '';
  };

  const inspectTransports = (servers: Array<{urls: string | string[]}>) => {
    let udp = false;
    let tcp = false;
    let tls = false;
    for (const s of servers) {
      const list = Array.isArray(s.urls) ? s.urls : [s.urls];
      for (const raw of list) {
        const u = String(raw || '').toLowerCase();
        if (u.startsWith('turns:')) {
          tls = true;
        } else if (u.startsWith('turn:')) {
          if (u.includes('transport=tcp')) tcp = true;
          else if (u.includes('transport=udp')) udp = true;
          else {
            udp = true;
          }
        }
      }
    }
    return {udp, tcp, tls};
  };

  const checkTurnRateLimit = (ip: string): boolean => {
    const now = Date.now();
    // Periodically prune expired buckets
    if (turnRateBuckets.size > 500) {
      for (const [k, v] of turnRateBuckets.entries()) {
        if (v.resetAt <= now) turnRateBuckets.delete(k);
      }
    }
    const existing = turnRateBuckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      turnRateBuckets.set(ip, {count: 1, resetAt: now + TURN_RATE_WINDOW_MS});
      return true;
    }
    if (existing.count >= TURN_RATE_LIMIT) return false;
    existing.count += 1;
    return true;
  };

  app.options('/api/turn-credentials', (req, res) => {
    const allowedOrigin = isAllowedTurnOrigin(req);
    if (allowedOrigin === '') {
      res.status(403).end();
      return;
    }
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    res.status(204).end();
  });

  app.get('/api/turn-credentials', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const allowedOrigin = isAllowedTurnOrigin(req);
    if (allowedOrigin === '') {
      res.status(403).json({error: 'Origin not allowed'});
      return;
    }
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }

    const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .toString()
      .split(',')[0]
      .trim();
    if (!checkTurnRateLimit(clientIp)) {
      res.status(429).json({error: 'Too many requests. Please wait a minute and retry.'});
      return;
    }

    // Provider 1 (Recommended): Cloudflare Realtime TURN short-lived ephemeral credentials
    const cfKeyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
    const cfApiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
    if (cfKeyId && cfApiToken && /^[a-zA-Z0-9-]+$/.test(cfKeyId)) {
      const cfEndpoints = [
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate`,
      ];
      for (const cfUrl of cfEndpoints) {
        try {
          const cfResp = await fetch(cfUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cfApiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ttl: 86400}),
          });
          if (cfResp.ok) {
            const payload = (await cfResp.json()) as {
              iceServers?:
                | {urls: string | string[]; username?: string; credential?: string}
                | Array<{urls: string | string[]; username?: string; credential?: string}>;
            };
            const cfServers = Array.isArray(payload.iceServers)
              ? payload.iceServers
              : payload.iceServers
                ? [payload.iceServers]
                : [];
            const merged = [...DEFAULT_STUN_SERVERS, ...cfServers];
            const transports = inspectTransports(cfServers);
            if (transports.udp || transports.tcp || transports.tls) {
              res.json({
                iceServers: merged,
                turnConfigured: true,
                provider: 'cloudflare',
                transports,
                expiresInSeconds: 86400,
              });
              return;
            }
            break;
          }
          if (cfResp.status === 404) {
            continue;
          }
          console.error(`Cloudflare TURN credential request returned HTTP ${cfResp.status}`);
          break;
        } catch (err) {
          console.error('Cloudflare TURN credential fetch failed:', err instanceof Error ? err.message : 'unknown error');
          break;
        }
      }
    }

    // Provider 2: Metered TURN ephemeral credentials API
    const meteredDomain = (process.env.METERED_APP_DOMAIN || '').trim().toLowerCase();
    const meteredApiKey = (process.env.METERED_API_KEY || '').trim();
    if (
      meteredDomain &&
      meteredApiKey &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(metered\.live|metered\.ca)$/.test(meteredDomain)
    ) {
      try {
        const meteredUrl = `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`;
        const mResp = await fetch(meteredUrl);
        if (mResp.ok) {
          const mServers = (await mResp.json()) as Array<{urls: string | string[]; username?: string; credential?: string}>;
          if (Array.isArray(mServers) && mServers.length > 0) {
            const transports = inspectTransports(mServers);
            if (transports.udp || transports.tcp || transports.tls) {
              res.json({
                iceServers: [...DEFAULT_STUN_SERVERS, ...mServers],
                turnConfigured: true,
                provider: 'metered',
                transports,
                expiresInSeconds: 3600,
              });
              return;
            }
          }
        } else {
          console.error(`Metered TURN credential request returned HTTP ${mResp.status}`);
        }
      } catch (err) {
        console.error('Metered TURN credential fetch failed:', err instanceof Error ? err.message : 'unknown error');
      }
    }

    // Provider 3: Custom static TURN server configured ONLY in server-side env vars
    const rawTurnUrls = (process.env.TURN_URLS || '').trim();
    const turnUsername = (process.env.TURN_USERNAME || '').trim();
    const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();
    if (rawTurnUrls && turnUsername && turnCredential) {
      const turnServers: Array<{urls: string; username?: string; credential?: string}> = [];
      for (const rawEntry of rawTurnUrls.split(',')) {
        const entry = rawEntry.trim();
        if (!entry) continue;
        if (entry.startsWith('stun:') || entry.startsWith('stuns:')) {
          turnServers.push({urls: entry});
        } else if (entry.startsWith('turn:') || entry.startsWith('turns:')) {
          turnServers.push({urls: entry, username: turnUsername, credential: turnCredential});
        }
      }
      const transports = inspectTransports(turnServers);
      if (transports.udp || transports.tcp || transports.tls) {
        res.json({
          iceServers: [...DEFAULT_STUN_SERVERS, ...turnServers],
          turnConfigured: true,
          provider: 'custom',
          transports,
          expiresInSeconds: 3600,
        });
        return;
      }
    }

    // Fallback: STUN-only when no server-side TURN credentials have been configured yet
    res.json({
      iceServers: DEFAULT_STUN_SERVERS,
      turnConfigured: false,
      provider: 'none',
      transports: {udp: false, tcp: false, tls: false},
      expiresInSeconds: 0,
      message: 'No dedicated TURN credentials are configured on the server yet.',
    });
  });

  app.get('/api/classroom/rooms', (_req, res) => {
    const summary = Array.from(rooms.values()).map((r) => ({
      roomId: r.roomId,
      participantCount: r.participants.size,
      strokeCount: r.strokes.length,
      messageCount: r.messages.length,
    }));
    res.json({rooms: summary});
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({server, path: '/ws/classroom'});

  wss.on('connection', (ws) => {
    let currentRoom: RoomState | null = null;
    let currentParticipant: Participant | null = null;

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }

      const type = msg.type;

      if (type === 'room:join') {
        if (currentRoom && currentParticipant) {
          currentRoom.participants.delete(ws);
          broadcast(currentRoom, {
            type: 'presence:update',
            participants: Array.from(currentRoom.participants.values()),
          });
        }

        const roomId = sanitizeRoomId(msg.roomId);
        const room = getOrCreateRoom(roomId);
        const clientId = sanitizeText(msg.clientId, 64) || `client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const userId = sanitizeText(msg.userId, 128) || clientId;
        const name = sanitizeText(msg.name, 60) || 'Guest Learner';
        const role = sanitizeText(msg.role, 24) || 'Student';
        const color = PARTICIPANT_COLORS[room.participants.size % PARTICIPANT_COLORS.length];

        currentRoom = room;
        currentParticipant = {
          clientId,
          userId,
          name,
          role,
          color,
          handRaised: false,
          joinedAt: Date.now(),
        };
        room.participants.set(ws, currentParticipant);

        ws.send(
          JSON.stringify({
            type: 'room:init',
            roomId: room.roomId,
            self: currentParticipant,
            strokes: room.strokes,
            messages: room.messages,
            boardTheme: room.boardTheme,
            participants: Array.from(room.participants.values()),
          }),
        );

        broadcast(
          room,
          {
            type: 'presence:update',
            participants: Array.from(room.participants.values()),
          },
          ws,
        );
        return;
      }

      if (!currentRoom || !currentParticipant) return;

      if (type === 'stroke:add' && isValidStroke(msg.stroke)) {
        const rawStroke = msg.stroke;
        // Idempotent guard
        if (!currentRoom.strokes.some((s) => s.id === rawStroke.id)) {
          const cleanPoints = Array.isArray(rawStroke.points)
            ? rawStroke.points
                .slice(0, 2000)
                .filter((p): p is StrokePoint => typeof p?.x === 'number' && typeof p?.y === 'number')
            : undefined;
          const cleanStroke: WhiteboardStroke = {
            id: rawStroke.id,
            tool: rawStroke.tool,
            color: rawStroke.color,
            width: rawStroke.width,
            points: cleanPoints,
            startX: typeof rawStroke.startX === 'number' ? rawStroke.startX : undefined,
            startY: typeof rawStroke.startY === 'number' ? rawStroke.startY : undefined,
            endX: typeof rawStroke.endX === 'number' ? rawStroke.endX : undefined,
            endY: typeof rawStroke.endY === 'number' ? rawStroke.endY : undefined,
            text: typeof rawStroke.text === 'string' ? rawStroke.text.slice(0, 200) : undefined,
            authorId: currentParticipant.userId,
            authorName: currentParticipant.name,
            createdAt: Date.now(),
          };
          if (currentRoom.strokes.length >= 600) {
            currentRoom.strokes.shift();
          }
          currentRoom.strokes.push(cleanStroke);
          broadcast(currentRoom, {type: 'stroke:added', stroke: cleanStroke}, ws);
        }
        return;
      }

      if (type === 'stroke:undo') {
        const strokeId = sanitizeText(msg.strokeId, 80);
        if (strokeId) {
          currentRoom.strokes = currentRoom.strokes.filter((s) => s.id !== strokeId);
        } else {
          currentRoom.strokes.pop();
        }
        broadcast(currentRoom, {type: 'board:sync', strokes: currentRoom.strokes});
        return;
      }

      if (type === 'board:clear') {
        currentRoom.strokes = [];
        broadcast(currentRoom, {type: 'board:sync', strokes: []});
        return;
      }

      if (type === 'board:theme') {
        const theme = msg.theme;
        if (theme === 'whiteboard' || theme === 'chalkboard' || theme === 'grid') {
          currentRoom.boardTheme = theme;
          broadcast(currentRoom, {type: 'board:theme', theme});
        }
        return;
      }

      if (type === 'cursor:move') {
        const x = msg.x;
        const y = msg.y;
        if (typeof x === 'number' && typeof y === 'number') {
          broadcast(
            currentRoom,
            {
              type: 'cursor:update',
              clientId: currentParticipant.clientId,
              name: currentParticipant.name,
              color: currentParticipant.color,
              x,
              y,
            },
            ws,
          );
        }
        return;
      }

      if (type === 'chat:send') {
        const text = sanitizeText(msg.text, 600);
        const id = sanitizeText(msg.id, 80) || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        if (!text) return;
        if (!currentRoom.messages.some((m) => m.id === id)) {
          const chatMessage: ChatMessage = {
            id,
            senderId: currentParticipant.userId,
            senderName: currentParticipant.name,
            senderRole: currentParticipant.role,
            text,
            timestamp: Date.now(),
          };
          if (currentRoom.messages.length >= 250) {
            currentRoom.messages.shift();
          }
          currentRoom.messages.push(chatMessage);
          broadcast(currentRoom, {type: 'chat:message', message: chatMessage});
        }
        return;
      }

      if (type === 'hand:toggle') {
        currentParticipant.handRaised = !currentParticipant.handRaised;
        broadcast(currentRoom, {
          type: 'presence:update',
          participants: Array.from(currentRoom.participants.values()),
        });
      }
    });

    ws.on('close', () => {
      if (currentRoom && currentParticipant) {
        currentRoom.participants.delete(ws);
        broadcast(currentRoom, {
          type: 'presence:update',
          participants: Array.from(currentRoom.participants.values()),
        });
        broadcast(currentRoom, {
          type: 'cursor:remove',
          clientId: currentParticipant.clientId,
        });
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KingsBridge server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
