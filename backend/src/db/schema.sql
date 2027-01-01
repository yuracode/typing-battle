-- ユーザーテーブル
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname VARCHAR(30) NOT NULL UNIQUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- お題テーブル
CREATE TABLE IF NOT EXISTS topics (
  id SERIAL PRIMARY KEY,
  type VARCHAR(10) NOT NULL CHECK (type IN ('japanese', 'code')),
  language VARCHAR(20),  -- java / javascript / python / null(japanese)
  category VARCHAR(20),  -- 日本語の分類: it / programming / test / spec / null(未分類・コード)
  content TEXT NOT NULL,
  furigana TEXT,         -- カタカナ表記
  romaji TEXT,           -- ローマ字表記
  difficulty SMALLINT DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,   -- 出題するか
  custom BOOLEAN NOT NULL DEFAULT FALSE,   -- 先生が画面から追加したお題か
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- スコアテーブル（練習・対戦共通）
CREATE TABLE IF NOT EXISTS scores (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  topic_id INTEGER REFERENCES topics(id),
  mode VARCHAR(10) NOT NULL CHECK (mode IN ('practice', 'battle')),
  wpm INTEGER NOT NULL,
  accuracy NUMERIC(5,2) NOT NULL,
  typed_chars INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 対戦セッションテーブル
CREATE TABLE IF NOT EXISTS battle_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status VARCHAR(20) NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'countdown', 'active', 'finished')),
  topic_id INTEGER REFERENCES topics(id),
  time_limit INTEGER DEFAULT 180,
  started_at TIMESTAMP WITH TIME ZONE,
  ended_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 対戦参加者テーブル
CREATE TABLE IF NOT EXISTS battle_participants (
  session_id UUID REFERENCES battle_sessions(id),
  user_id UUID REFERENCES users(id),
  wpm INTEGER,
  accuracy NUMERIC(5,2),
  typed_chars INTEGER DEFAULT 0,
  rank INTEGER,
  finished_at TIMESTAMP WITH TIME ZONE,
  PRIMARY KEY (session_id, user_id)
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_scores_user_id ON scores(user_id);
CREATE INDEX IF NOT EXISTS idx_scores_created_at ON scores(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_battle_participants_session ON battle_participants(session_id);

-- キーごとの正解・ミスの回数（苦手キーの分析用。1日1行に足し込む）
CREATE TABLE IF NOT EXISTS key_stats (
  user_id UUID NOT NULL REFERENCES users(id),
  key VARCHAR(1) NOT NULL,
  day DATE NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  misses INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, key, day)
);

-- イベントモード結果テーブル（1人1回の通し記録）
CREATE TABLE IF NOT EXISTS event_results (
  id SERIAL PRIMARY KEY,
  nickname VARCHAR(30) NOT NULL,
  total_score INTEGER NOT NULL,
  rank VARCHAR(1) NOT NULL CHECK (rank IN ('S', 'A', 'B', 'C')),
  typed_chars INTEGER NOT NULL DEFAULT 0,
  mistakes INTEGER NOT NULL DEFAULT 0,
  steps JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_event_results_score ON event_results(total_score DESC);
