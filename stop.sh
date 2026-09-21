#!/bin/bash

echo "=== Typing Battle 停止スクリプト ==="

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

# 指定パターンに一致するプロセスを停止（TERM → 残っていれば KILL）
kill_pattern() {
  local label="$1" pattern="$2"
  local pids
  pids=$(pgrep -f "$pattern" | grep -v "^$$\$")
  if [ -z "$pids" ]; then
    echo "  - $label: 起動していません"
    return
  fi
  echo "  - $label: 停止中 (PID: $(echo $pids | tr '\n' ' '))"
  kill $pids 2>/dev/null
  sleep 1
  pids=$(pgrep -f "$pattern")
  if [ -n "$pids" ]; then
    kill -9 $pids 2>/dev/null
  fi
}

# 指定ポートを掴んでいるプロセスを停止（パターンで拾えなかった場合の保険）
kill_port() {
  local port="$1"
  local pids
  pids=$(lsof -t -i :"$port" 2>/dev/null || ss -lptn "sport = :$port" 2>/dev/null | grep -oP 'pid=\K[0-9]+' | sort -u)
  if [ -n "$pids" ]; then
    echo "  - ポート $port を使用中のプロセスを停止 (PID: $(echo $pids | tr '\n' ' '))"
    kill -9 $pids 2>/dev/null
  fi
}

echo "[1/3] フロントエンド (vite) 停止..."
kill_pattern "vite" "$PROJECT_DIR/frontend/node_modules/.*vite"
kill_pattern "vite (npm)" "^npm run dev$|^sh -c vite"
kill_port 5173

echo "[2/3] バックエンド (tsx) 停止..."
kill_pattern "tsx" "$PROJECT_DIR/backend/node_modules/.*tsx"
kill_pattern "tsx (node)" "^sh -c tsx watch src/index.ts"
kill_port 3001

echo "[3/3] Docker コンテナ (PostgreSQL + Redis) 停止..."
if command -v docker &> /dev/null; then
  (cd "$PROJECT_DIR" && docker compose down)
else
  echo "  - docker が見つかりません（スキップ）"
fi

echo ""
echo "✅ 停止完了"
