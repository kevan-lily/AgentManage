#!/bin/bash
# AgentManageUI 重启脚本：先停止本项目开发服务器，再重新后台启动并等待就绪
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "正在重启 AgentManageUI..."
"$SCRIPT_DIR/stop.sh"
sleep 1
"$SCRIPT_DIR/start.sh"
