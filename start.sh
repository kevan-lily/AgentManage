#!/bin/bash
# AgentManageUI 启动脚本：后台启动 Vite 开发服务器，写入 PID 并等待端口就绪
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-5173}"
HOST="${HOST:-0.0.0.0}"
LOG_DIR="$PROJECT_DIR/logs"
LOG_FILE="$LOG_DIR/dev.log"
PID_FILE="$LOG_DIR/dev.pid"
VITE_BIN="$PROJECT_DIR/node_modules/vite/bin/vite.js"

mkdir -p "$LOG_DIR"

# 读取 PID 并判断进程是否存活且属于本项目
is_running() {
  if [ -f "$PID_FILE" ]; then
    local pid
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

# 端口已被监听但可能不是本项目进程：先检查 HTTP 响应
port_in_use() {
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1
}

if [ ! -f "$VITE_BIN" ]; then
  echo "启动失败：未找到 $VITE_BIN，请先在项目目录执行 npm install"
  exit 1
fi

if is_running; then
  PID="$(cat "$PID_FILE")"
  echo "服务已在运行（PID $PID，端口 $PORT）"
  echo "地址：http://127.0.0.1:$PORT/"
  exit 0
fi

rm -f "$PID_FILE"

if port_in_use; then
  echo "启动失败：端口 $PORT 已被其它进程占用"
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true
  echo "可先执行 ./stop.sh 清理本项目占用，或使用 PORT=5174 ./start.sh 指定其它端口"
  exit 1
fi

echo "启动 AgentManageUI 开发服务器（端口 $PORT）..."
cd "$PROJECT_DIR"
# 直接启动 vite 可执行入口，便于用 PID 精确管理
nohup node "$VITE_BIN" --host "$HOST" --port "$PORT" >> "$LOG_FILE" 2>&1 < /dev/null &
PID=$!
echo "$PID" > "$PID_FILE"

# 等待服务端口可访问（最多约 20 秒）
for _ in $(seq 1 40); do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "启动失败：进程已退出，最近日志如下"
    tail -n 40 "$LOG_FILE" 2>/dev/null || true
    rm -f "$PID_FILE"
    exit 1
  fi
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then
    echo "启动成功（PID $PID，端口 $PORT）"
    echo "地址：http://127.0.0.1:$PORT/"
    echo "日志：$LOG_FILE"
    exit 0
  fi
  sleep 0.5
done

echo "启动超时：端口 $PORT 未在 20 秒内就绪，最近日志如下"
tail -n 40 "$LOG_FILE" 2>/dev/null || true
exit 1
