import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { registerBattleHandlers } from './socket/battleHandler';
import { registerPracticeHandlers } from './socket/practiceHandler';
import topicsRouter, { ensureTopicColumns } from './routes/topics';
import scoresRouter from './routes/scores';
import usersRouter from './routes/users';
import hostRouter from './routes/host';
import { announceHostPin } from './hostAuth';
import { ensureKeyStatsTable } from './growth';
import eventRouter, { ensureEventTable } from './routes/event';

dotenv.config();

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

app.use(cors());
app.use(express.json());

// REST API
app.use('/api/topics', topicsRouter);
app.use('/api/scores', scoresRouter);
app.use('/api/users', usersRouter);
app.use('/api/event', eventRouter);
app.use('/api/host', hostRouter);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// フロントエンド静的ファイル配信（本番用）
const frontendDist = path.join(__dirname, '../../frontend/dist');
app.use(express.static(frontendDist));
app.get('*', (_req, res) => {
  res.sendFile(path.join(frontendDist, 'index.html'));
});

// Socket.IO
io.on('connection', (socket) => {
  console.log(`🔌 Client connected: ${socket.id}`);
  registerBattleHandlers(io, socket);
  registerPracticeHandlers(io, socket);

  socket.on('disconnect', () => {
    console.log(`🔌 Client disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3001;
ensureEventTable().catch((err) => console.error('event_results table init failed', err));

/** 既存DBに足りない列・テーブルを追加する。ないと出題できないので、DBの起動を待って成功するまで繰り返す */
async function migrate() {
  try {
    await ensureTopicColumns();
    await ensureKeyStatsTable();
  } catch (err) {
    console.error('データベースの更新に失敗。3秒後に再試行します', err);
    setTimeout(migrate, 3000);
  }
}
void migrate();

httpServer.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  announceHostPin();
});
