import { Server, Socket } from 'socket.io';
import { query } from '../db/client';
import { calcWpm, isCount, isPlausibleSpeed, maxTypedChars } from '../scoring';
import { fetchBestKpm, MIN_CHARS_FOR_KPM } from '../ranking';
import { saveKeyStats } from '../growth';
import { safeOn } from './safeOn';

export function registerPracticeHandlers(_io: Server, socket: Socket) {
  // 練習開始：ランダムお題を返す
  safeOn(socket, 'practice:start', async ({ topicId }: { topicId?: number }) => {
    try {
      let rows;
      if (topicId) {
        rows = await query('SELECT * FROM topics WHERE id = $1', [topicId]);
      } else {
        rows = await query('SELECT * FROM topics WHERE enabled ORDER BY RANDOM() LIMIT 1');
      }
      if (rows.length === 0) {
        socket.emit('practice:error', { message: 'お題がありません' });
        return;
      }
      socket.emit('practice:topic', { topic: rows[0] });
    } catch (err) {
      console.error('practice:start error', err);
      socket.emit('practice:error', { message: 'サーバーエラー' });
    }
  });

  // キーごとの正解・ミス（練習・対戦の両方から届く）
  safeOn(socket, 'key_stats', async ({ userId, keys }: { userId: string; keys: unknown }) => saveKeyStats(userId, keys));

  // 練習完了：スコア保存
  safeOn(
    socket,
    'practice:complete',
    async ({
      userId,
      topicId,
      accuracy,
      typedChars,
      durationMs,
    }: {
      userId: string;
      topicId: number;
      accuracy: number;
      typedChars: number;
      durationMs: number;
    }) => {
      try {
        const [topic] = await query('SELECT * FROM topics WHERE id = $1', [topicId]);
        if (
          !topic ||
          !isCount(typedChars) || typedChars === 0 || typedChars > maxTypedChars(topic) ||
          !Number.isInteger(durationMs) || durationMs < 0 || !isPlausibleSpeed(typedChars, durationMs) ||
          !isCount(accuracy) || accuracy > 100
        ) {
          socket.emit('practice:error', { message: 'スコアが正しくないため保存できませんでした' });
          return;
        }
        const previousBest = await fetchBestKpm(userId, topic);
        const kpm = durationMs > 0 ? Math.round((typedChars * 60000) / durationMs) : 0;
        // 初回は比べる相手がないので更新扱いにしない
        const isNewBest = typedChars >= MIN_CHARS_FOR_KPM && previousBest !== null && kpm > previousBest;
        const rows = await query(
          `INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy, typed_chars, duration_ms)
           VALUES ($1, $2, 'practice', $3, $4, $5, $6) RETURNING *`,
          [userId, topicId, calcWpm(typedChars, durationMs), accuracy, typedChars, durationMs]
        );
        socket.emit('practice:saved', { score: rows[0], newBest: isNewBest ? { kpm, previous: previousBest } : null });
      } catch (err) {
        console.error('practice:complete error', err);
        socket.emit('practice:error', { message: 'スコア保存失敗' });
      }
    }
  );
}
