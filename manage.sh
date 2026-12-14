#!/bin/bash
# AgentManageUI 管理脚本

# 注意：目录名是 AgentManangeUI（三个 n）
PROJECT_DIR="/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI"

case "$1" in
  start)
    echo "启动开发服务器..."
    cd "$PROJECT_DIR" && npm run dev
    ;;
  build)
    echo "构建生产版本..."
    cd "$PROJECT_DIR" && npm run build
    ;;
  stop)
    echo "停止所有相关进程..."
    pkill -f "$PROJECT_DIR/node_modules/.bin/vite" 2>/dev/null || echo "没有运行中的进程"
    ;;
  status)
    echo "检查服务状态..."
    if pgrep -f "$PROJECT_DIR/node_modules/.bin/vite" > /dev/null; then
      echo "✅ 服务运行中"
      pgrep -f "$PROJECT_DIR/node_modules/.bin/vite"
    else
      echo "❌ 服务未运行"
    fi
    
    # 检查端口占用
    echo ""
    echo "端口占用情况:"
    for port in 5173 5174 5175 5176 5177; do
      if lsof -i :$port > /dev/null 2>&1; then
        echo "  端口 $port: 被占用"
      else
        echo "  端口 $port: 空闲"
      fi
    done
    ;;
  open)
    echo "打开浏览器..."
    # 查找正在运行的端口
    for port in 5173 5174 5175 5176 5177; do
      if curl -s "http://localhost:$port" > /dev/null 2>&1; then
        open "http://localhost:$port"
        echo "已打开 http://localhost:$port"
        exit 0
      fi
    done
    echo "未找到运行中的服务"
    ;;
  restart)
    echo "重启服务..."
    $0 stop
    sleep 2
    echo ""
    $0 start
    ;;
  clean)
    echo "清理所有 vite 进程和端口占用..."
    pkill -f "$PROJECT_DIR/node_modules/.bin/vite" 2>/dev/null
    for port in 5173 5174 5175 5176 5177 5178; do
      lsof -ti :$port | xargs kill -9 2>/dev/null
    done
    echo "清理完成"
    ;;
  logs)
    echo "查看最近的日志..."
    cd "$PROJECT_DIR" && npm run dev 2>&1 | head -30
    ;;
  *)
    echo "================================"
    echo "  AgentManageUI 管理工具"
    echo "================================"
    echo ""
    echo "用法: $0 {start|stop|restart|status|build|open|clean|logs}"
    echo ""
    echo "命令说明:"
    echo "  start   - 启动开发服务器"
    echo "  stop    - 停止服务"
    echo "  restart - 重启服务"
    echo "  status  - 查看服务状态和端口占用"
    echo "  build   - 构建生产版本"
    echo "  open    - 在浏览器中打开"
    echo "  clean   - 清理所有相关进程"
    echo "  logs    - 查看服务日志"
    echo ""
    echo "项目目录: $PROJECT_DIR"
    echo "默认端口: 5173"
    exit 1
    ;;
esac
