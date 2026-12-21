#!/bin/bash
# AgentManageUI 停止脚本：按 PID 文件、项目 vite 进程与项目占用的端口精确停止
set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-5173}"
PID_FILE="$PROJECT_DIR/logs/dev.pid"
VITE_PATTERN="$PROJECT_DIR/node_modules/.*vite"

# 收集目标 PID：PID 文件 + 本项目路径启动的 vite 进程
PIDS=()
if [ -f "$PID_FILE" ]; then
  PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    CMD="$(ps -p "$PID" -o command= 2>/dev/null || true)"
    case "$CMD" in
      *"$PROJECT_DIR"*vite*) PIDS+=("$PID") ;;
    esac
  fi
fi

while IFS= read -r pid; do
  [ -n "$pid" ] && PIDS+=("$pid")
done < <(pgrep -f "$VITE_PATTERN" 2>/dev/null || true)

# 端口监听进程若命令行属于本项目 vite 也纳入停止范围
while IFS= read -r pid; do
  [ -n "$pid" ] || continue
  CMD="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  case "$CMD" in
    *"$PROJECT_DIR"*vite*) PIDS+=("$pid") ;;
  esac
done < <(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)

# 去重
UNIQUE_PIDS=()
for pid in "${PIDS[@]:-}"; do
  [ -n "$pid" ] || continue
  duplicate=0
  for seen in "${UNIQUE_PIDS[@]:-}"; do
    if [ "$seen" = "$pid" ]; then
      duplicate=1
      break
    fi
  done
  if [ "$duplicate" -eq 0 ]; then
    UNIQUE_PIDS+=("$pid")
  fi
done

if [ "${#UNIQUE_PIDS[@]}" -eq 0 ]; then
  echo "没有找到运行中的 AgentManageUI 开发服务器"
  rm -f "$PID_FILE"
  exit 0
fi

echo "停止 AgentManageUI 开发服务器（PID：${UNIQUE_PIDS[*]}）..."
for pid in "${UNIQUE_PIDS[@]}"; do
  # 先温和终止父进程与子进程
  kill -TERM "$pid" 2>/dev/null || true
done

# 等待进程退出（最多约 5 秒）
for _ in $(seq 1 10); do
  alive=0
  for pid in "${UNIQUE_PIDS[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      alive=1
    fi
  done
  if [ "$alive" -eq 0 ]; then
    break
  fi
  sleep 0.5
done

# 仍存活的强制结束
for pid in "${UNIQUE_PIDS[@]}"; do
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL "$pid" 2>/dev/null || true
  fi
done

rm -f "$PID_FILE"

# 确认端口释放
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "提示：端口 $PORT 仍被其它进程占用"
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true
  exit 1
fi

echo "已停止，端口 $PORT 已释放"
