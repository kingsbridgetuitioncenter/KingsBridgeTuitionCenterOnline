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
