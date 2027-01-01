# Typing Battle - 授業用タイピング対戦システム

## プロジェクト概要
専門学校の授業で使用するリアルタイムタイピング対戦Webアプリ。
約30名の学生がブラウザから参加し、練習・対戦を行う。

## 技術スタック
- **フロントエンド**: React 18 + Vite + TypeScript + Tailwind CSS
- **バックエンド**: Node.js + Express + Socket.IO + TypeScript
- **リアルタイム/キャッシュ**: Redis（Docker）
- **永続化DB**: PostgreSQL（Docker）
- **ふりがなの自動入力**: kuromoji（ローマ字の判定は自作の `romajiEngine.ts`）
- **コンテナ**: Docker Compose

## ディレクトリ構成
```
typing-battle/
├── docker-compose.yml       # PostgreSQL + Redis
├── setup.sh                 # 初回セットアップ
├── start.sh / stop.sh       # 一括起動・停止（授業用）
├── setup-portproxy.ps1      # WSL2 に他のPCからつなぐためのWindows側の設定（削除は cleanup-portproxy.ps1）
├── event-settings.json      # イベントモードの設定
├── backend/
│   ├── src/
│   │   ├── index.ts         # サーバー起動・既存DBの更新
│   │   ├── hostAuth.ts      # 先生用PINの確認
│   │   ├── scoring.ts       # 速さ・正確率の計算、ありえない値の判定
│   │   ├── ranking.ts / growth.ts / exportCsv.ts  # ランキング / 成長グラフ・苦手キー / CSV
│   │   ├── teams.ts         # チーム分け
│   │   ├── topicInput.ts    # お題の検証・ふりがなの自動入力
│   │   ├── routes/          # REST API（topics, scores, users, host, event）
│   │   ├── socket/          # battleHandler（対戦）, practiceHandler（練習）
│   │   ├── db/              # schema.sql, seed.ts, testSpecTopics.ts
│   │   └── redis/
│   └── tests/
└── frontend/
    ├── src/
    │   ├── pages/           # Lobby, Practice, Battle, Result, Ranking, Stats, Topics, Event, EventBoard
    │   ├── components/      # TypingInput, ProgressBar, TeamBoard, TopicFilter, LineChart など
    │   ├── hooks/           # useKeyStats
    │   ├── utils/           # romajiEngine（ローマ字判定）, hostPin, teams
    │   ├── event/           # イベントモードの出題内容
    │   └── types/
    └── tests/
```

## 機能仕様
機能の一覧は README.md を参照。実装で守ること：

- スコアの計算と検証はサーバーで行う（`scoring.ts`）。クライアントが計算した WPM は信用しない
- Socket.IO のハンドラは `safeOn` で登録し、対戦セッションの読み書きは `withSessionLock` の中で行う
- 先生専用の操作は、REST は `requireHost`、Socket は `socket.data.isHost` で確認する
- 日付の区切りは日本時間、週は月曜始まり（DB は UTC）
- お題のふりがなは、ローマ字エンジンで打てる文字だけにする（`parseTopic` で検証）
- 標準のお題は起動のたびに seed が入れ直すため、画面からは非表示にしかできない
- テーブルや列を増やすときは、`schema.sql` と起動時の更新（`index.ts` の `migrate`）の両方に書く

## データベーススキーマ
`backend/src/db/schema.sql` を参照（users, topics, scores, battle_sessions, battle_participants, key_stats, event_results）。
対戦中の状態は Redis の `battle:session` に1つだけ持つ。

## Socket.IOイベント
README.md の「Socket.IO イベント」を参照。

## ポート設定
- フロントエンド: 5173
- バックエンド: 3001
- PostgreSQL: 5432
- Redis: 6379

## 起動コマンド
```bash
# 初回セットアップ
docker-compose up -d
cd backend && npm install && npm run db:seed
cd ../frontend && npm install

# 開発起動
cd backend && npm run dev        # ターミナル1
cd frontend && npm run dev       # ターミナル2

# テスト（Docker 不要）
cd backend && npm test
cd frontend && npm test
```

## 注意事項
- WSL2環境での開発を想定
- kuromoji の辞書は、ふりがなの自動入力を最初に使うときに1回だけ読み込む
