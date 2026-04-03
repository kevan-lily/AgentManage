# AgentManageUI 项目指令

## 项目背景

AgentManageUI 是一个用于管理 OpenClaw Agent 配置的 Web 前端界面，基于 Vue 3 + Vite + Element Plus 构建。

## 技术栈

- **框架**: Vue 3 (Composition API)
- **构建工具**: Vite
- **UI 组件**: Element Plus
- **路由**: Vue Router
- **状态管理**: Pinia
- **Markdown 渲染**: marked

## 项目结构

```
src/
├── components/
│   ├── config/        # 配置管理组件
│   ├── dashboard/     # 仪表盘组件
│   ├── identity/      # 身份管理组件
│   ├── memory/        # 记忆管理组件
│   └── ...
├── stores/
│   └── openclaw.js    # Pinia store，管理配置和文件
├── router/
│   └── index.js       # 路由配置
└── App.vue            # 根组件
```

## 核心功能

1. **仪表盘** - 显示今日任务、工作文档、工作轨迹、快捷操作
2. **身份管理** - 编辑 SOUL.md、USER.md、IDENTITY.md
3. **记忆管理** - 编辑 MEMORY.md 和每日笔记
4. **配置管理** - 编辑 openclaw.json 的各个部分
5. **技能管理** - 查看和管理 Skills
6. **项目配置** - 生成 .openclaw/CLAUDE.md 模板

## 开发规范

### 文件操作

- 使用 File System Access API 直接读写本地文件
- 所有文件操作通过 `useOpenClawStore()` 进行
- 保存后自动刷新相关数据

### 组件规范

- 使用 `<script setup>` 语法
- Props 和 Emits 需要明确定义
- 样式使用 `<style scoped>`

### 样式约定

- 主色调：蓝色系 (#3b82f6)
- 圆角：8-12px
- 间距：8/12/16/20px
- 字体：系统默认

## 注意事项

- 本地运行访问 http://localhost:5173
- 需要先加载配置目录（~/.openclaw）才能使用
- 支持导出配置备份
