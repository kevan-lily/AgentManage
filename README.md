# AgentManageUI - OpenCode 管理客户端

一个基于 Vue 3 的 OpenCode 管理界面，通过自研 OpenCode 插件（`plugin/`）的 RPC 通道管理配置、身份、记忆、技能、MCP 服务器与项目等。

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

前端需要连接一个运行中的 OpenCode 服务（经 OpenChamber 暴露的 HTTP 地址），插件以 OpenCode 插件形式随服务加载。

## 📦 功能模块

- ✅ 仪表盘 - 统计信息、会话时间线与快捷操作
- ✅ 全局指令 - AGENTS.md 可视化编辑
- ✅ 用户信息 - user.md 编辑
- ✅ 长期记忆 - memory.md 可视化编辑
- ✅ 每日笔记 - 列表、创建与查看
- ✅ 记忆搜索 - 记忆库语义检索界面
- ✅ 技能管理 - 技能列表、编辑与本地导入
- ✅ 权限配置 - permissions/policies 可视化编辑
- ✅ 基础配置 - opencode.json（JSONC）编辑
- ✅ 模型配置 - providers / 默认模型管理
- ✅ Agent 管理 - agent 文件与权限编辑
- ✅ MCP 服务器管理 - mcp.servers 的增删改与运行状态
- ✅ 项目管理 - 最近项目、项目级 opencode.json、命令模板、VCS 概览
- ✅ 备份导入导出 - 配置备份 zip（导出自动脱敏 apiKey）
- ✅ 工作台每日简报 - 会话/用量聚合卡片，随仪表盘刷新联动
- ✅ Agent 工位卡片墙 - AgentEditor 列表升级为头像卡片墙，角色徽标与头像本地渲染
- ✅ 新建 Agent 岗位向导 - 分步引导创建 agent 岗位（模式、权限、模型一键配置）
- ✅ 拖拽组队任务栏 - 任务卡拖拽组队与任务单导出；已验证：session.create/session.prompt 实测打通，任务卡可一键发起 OpenCode 会话（队长调度队员）

## 🔧 技术栈

- Vue 3 + Vite
- Element Plus
- Vue Router
- Pinia
- 自研 OpenCode 插件（TypeScript，`plugin/`，RPC handlers + 文件服务）

## 📖 使用说明

1. **连接服务**: 在顶部连接条填入 OpenCode 服务地址与 Basic 凭据
2. **加载配置**: 点击左侧工具栏「连接并加载」，读取服务端配置
3. **编辑内容**: 在各个模块中编辑配置、身份、记忆、技能等
4. **备份恢复**: 在导入导出页面导出（自动脱敏 apiKey）或导入备份

## 🎯 核心特性

- 🇨🇳 **全中文界面** - 所有界面元素均为中文
- 📝 **可视化编辑** - 不用手写文件，通过表单与编辑器管理
- 👁 **实时校验** - JSONC 语法校验与模板绑定校验
- 💾 **安全备份** - 导出备份自动脱敏 apiKey，导入防 zip 路径穿越
- 🔌 **服务端插件** - 文件操作全部经插件 RPC 完成，前端不直接触盘

## 🔗 相关链接

- 设计文档: `docs/superpowers/specs/2026-12-09-agentmanageui-opencode-design.md`
- 实施计划: `docs/superpowers/plans/2026-12-09-agentmanageui-opencode.md`
