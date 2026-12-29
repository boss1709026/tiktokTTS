import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { LiveRoom } from './lib/live-room.js';
import { createSynthesizer, DEFAULT_VOICE, MAX_TEXT, VOICES } from './lib/tts.js';
import { resolveUsername } from './lib/username.js';

const HEARTBEAT_MS = 30_000;
const MAX_ROOMS = 50;
/** Vercel đóng mọi kết nối sau 300 giây, nên báo trang mở kết nối mới trước lúc đó. */
const VERCEL_ROTATE_MS = 270_000;

export function createServer({ synthesize = createSynthesizer(), createRoom = (name) => new LiveRoom(name), rotateMs = 0 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

  app.get('/api/voices', (_req, res) => {
    res.json(Object.entries(VOICES).map(([id, { label }]) => ({ id, label })));
  });

  app.get('/api/tts', async (req, res) => {
    const text = typeof req.query.text === 'string' ? req.query.text.trim() : '';
    const voice = req.query.voice ?? DEFAULT_VOICE;
    if (!text || text.length > MAX_TEXT) return res.status(400).json({ error: `Nội dung phải từ 1 đến ${MAX_TEXT} ký tự.` });
    if (typeof voice !== 'string' || !Object.hasOwn(VOICES, voice)) return res.status(400).json({ error: 'Giọng đọc không hợp lệ.' });
    try {
      const { audio, voice: spokenBy } = await synthesize(text, voice);
      const cacheControl = spokenBy === voice ? 'private, max-age=3600' : 'no-store';
      res.set({ 'Cache-Control': cacheControl, 'X-Voice': spokenBy }).type('audio/mpeg').send(audio);
    } catch (err) {
      console.error('[TTS]', err?.message ?? err);
      res.status(502).json({ error: 'Không tạo được giọng đọc.' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4_096 });
  /** username -> { room, clients } */
  const rooms = new Map();

  const send = (ws, message) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };

  function leave(ws) {
    const entry = rooms.get(ws.username);
    ws.username = null;
    if (!entry) return;
    entry.clients.delete(ws);
    if (entry.clients.size === 0) {
      rooms.delete(entry.room.username);
      entry.room.close();
    }
  }

  function openRoom(username) {
    const room = createRoom(username);
    const entry = { room, clients: new Set() };
    const broadcast = (message) => entry.clients.forEach((ws) => send(ws, message));
    room.on('event', (event) => broadcast({ type: 'event', event }));
    room.on('status', (status) => broadcast({ type: 'status', username, ...status }));
    room.on('viewers', (count) => broadcast({ type: 'viewers', count }));
    rooms.set(username, entry);
    return entry;
  }

  async function join(ws, input) {
    const request = ws.request = Symbol('join');
    leave(ws);
    let username;
    try {
      username = await resolveUsername(input);
    } catch (err) {
      if (ws.request === request) send(ws, { type: 'status', state: 'error', message: err.message });
      return;
    }
    // Người dùng đã bấm ngắt, đổi kênh hoặc đóng trang trong lúc chờ.
    if (ws.request !== request || ws.readyState !== ws.OPEN) return;

    let entry = rooms.get(username);
    const stopped = entry && ['error', 'offline'].includes(entry.room.status.state);
    if (!entry && rooms.size >= MAX_ROOMS) {
      send(ws, { type: 'status', state: 'error', message: 'Máy chủ đang theo dõi quá nhiều phòng, hãy thử lại sau.' });
      return;
    }
    if (stopped) {
      const { clients, room } = entry;
      room.close();
      entry = openRoom(username);
      clients.forEach((client) => entry.clients.add(client));
    }
    const isNew = !entry || stopped;
    entry ??= openRoom(username);
    entry.clients.add(ws);
    ws.username = username;
    entry.clients.forEach((client) => {
      if (client === ws || stopped) send(client, { type: 'status', username, ...entry.room.status });
    });
    if (entry.room.viewers) send(ws, { type: 'viewers', count: entry.room.viewers });
    if (isNew) entry.room.start();
  }

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    if (rotateMs) send(ws, { type: 'rotate', afterMs: rotateMs });
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    ws.on('close', () => { ws.request = null; leave(ws); });
    ws.on('message', (raw) => {
      let message;
      try { message = JSON.parse(raw); } catch { return; }
      if (message?.type === 'connect') join(ws, message.username);
      else if (message?.type === 'disconnect') { ws.request = null; leave(ws); }
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));

  return { server, wss, rooms };
}

const { server } = createServer({ rotateMs: process.env.VERCEL ? VERCEL_ROTATE_MS : 0 });
// Vercel dùng server được export này; khi chạy trên máy thì tự lắng nghe ở dưới.
export default server;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Mở trang web tại http://localhost:${port}`));
}
