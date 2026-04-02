# AgentManageUI - OpenClaw 管理客户端

一个纯前端的 OpenClaw Agent 癱理理界面，用于管理身份、记忆、工具和配置等。

## 🚀 快速开始

```bash
# 安装依赖
cd AgentManageUI
npm install

# 启动开发服务器
npm run dev

# 访问
浏览器打开 http://localhost:5173
```

## 📦 功能模块

### 已实现
- ✅ 仪表盘 - 统计信息和快捷操作
- ✅ 身份管理 - SOUL.md 可视化编辑
- ✅ 用户信息 - USER.md 编辑
- ✅ 长期记忆 - MEMORY.md 可视化编辑
- ✅ 每日笔记 - 列表和创建、查看
- ✅ 记忆搜索 - 搜索界面
- ✅ Skills 管理 - 列表和安装
- ✅ 脚本工具 - 占位
- ✅ 权限配置 - 占位
- ✅ 配置管理 - openclaw.json 编辑
- ✅ 模型配置 - 占位
- ✅ 通道配置 - 占位
- ✅ 项目配置 - 项目级 CLAUDE.md 生成
- ✅ 导入导出 - 配置备份和恢复

### 待开发
- 📝 讷忆语义搜索（对接 OpenClaw API)
- 📝 Skill 安装对话框
- 📝 脚本工具编辑器
- 📝 权限配置可视化编辑
- 📝 模型配置详细编辑
- 📋 Git 上下文集成

## 🔧 抷术栈

- Vue 3 + Vite
- Element Plus
- Vue Router
- Pinia
- File System Access API

## 📖 使用说明

1. **加载工作区**: 点击右上角「加载工作区」按钮，选择 `~/.openclaw/workspace` 目录
2. **编辑内容**: 在各个模块中编辑身份、记忆、配置等
3. **保存更改**: 点击「保存所有」按钮保存到本地文件
4. **导出备份**: 在导入导出页面导出所有配置

## 🎯 核心特性

- 🇨🇳 **全中文界面** - 所有界面元素均为中文
- 📝 **可视化编辑** - 不用手写文件，通过表单、拖拽等方式管理
- 👁 **实时预览** - 修改后可预览生成的文件内容
- 💾 **本地存储** - 支持导出/导入配置
- 📂 **文件同步** - 使用 File System Access API 直接读写本地文件

## 📸 截图

(待添加)

## 🔗 相关链接

- OpenClaw 文档: https://docs.openclaw.ai
- ClawHub: https://clawhub.ai
