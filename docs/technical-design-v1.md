# 个人 AI 桌宠助理技术方案 v1

## 1. 目标

本文把 `PRD v1`（产品需求文档）翻译成可开发的技术方案。当前先锁定 `M0`（工程骨架阶段），目标是让 `Tauri + React + Node.js sidecar + SQLite`（桌面外壳 + 前端界面 + Node 子进程 + 本地数据库）跑通。

`M0`（工程骨架阶段）只证明架构可运行，不证明产品完整好用。

## 2. M0 最终约定

1. 不保留 `Electron`（旧桌面框架）。
2. 删除旧 `Electron`（旧桌面框架）文件时使用 `trash`（回收站删除），不直接硬删。
3. `SQLite`（本地数据库）先放项目本地 `.local-data/desktop-pet.sqlite`（本地开发数据库）。
4. `Node.js sidecar`（Node 子进程）使用本机 `HTTP`（本机接口），只监听 `127.0.0.1`（本机地址）。
5. `M0`（工程骨架阶段）只做 `agent`（智能体）骨架，不接真实 `LLM`（大模型）。
6. `M0`（工程骨架阶段）只做 `/health`（健康检查）链路，不做聊天、总结、文件搜索、提醒。
7. `agent`（智能体）结构参考 `docs/agent-architecture-reference.md`（agent 架构参考文档），但只取 `session`（会话）、`tool registry`（工具注册表）、`event stream`（事件流）、`provider adapter`（模型适配器）。
8. `Tauri`（桌面外壳）负责窗口和启动 `sidecar`（子进程）。
9. `React`（前端界面）负责基础桌宠界面和健康状态显示。
10. `Node.js sidecar`（Node 子进程）负责后台接口、`agent`（智能体）骨架和 `SQLite`（本地数据库）。

## 3. M0 范围

### 3.1 M0 包含

- 建立 `Tauri`（桌面外壳）工程。
- 建立 `React`（前端界面）工程。
- 建立 `Node.js sidecar`（Node 子进程）工程。
- 建立 `SQLite`（本地数据库）迁移脚本。
- 预留 `agent`（智能体）、`tools`（工具）、`events`（事件）、`llm`（大模型）的目录和接口边界。
- 打通 `React → Tauri → sidecar → SQLite`（前端到桌面外壳到子进程到数据库）的最小链路。

### 3.2 M0 不包含

- 完整聊天能力。
- `LLM`（大模型）意图判断。
- 文件搜索。
- 休息提醒。
- 今日总结。
- `Telegram`（远程消息平台）入口。
- 多 `agent`（智能体）协作。
- 高风险工具执行。

## 4. 架构分工

### 4.1 Tauri

`Tauri`（桌面外壳）负责桌面应用本身：

- 创建透明、无边框、置顶窗口。
- 窗口背景必须完全透明，用户不应该看到外层透明框或卡片边界。
- 预留窗口位置控制能力，后续支持桌宠自己在屏幕上移动。
- 管理应用启动和关闭。
- 启动 `Node.js sidecar`（Node 子进程）。
- 提供 `command`（命令）给 `React`（前端界面）调用。
- 转发 `React`（前端界面）请求到 `sidecar`（子进程）。

`M0`（工程骨架阶段）里 `Tauri`（桌面外壳）不做复杂业务逻辑。

### 4.2 React

`React`（前端界面）负责用户能看到和操作的部分：

- 只显示桌宠形象、气泡和必要交互控件。
- 不显示外层卡片背景、边框、阴影或固定矩形容器。
- 桌宠本体区域需要可拖动。
- 显示当前连接状态。
- 显示健康检查结果。
- 调用 `Tauri command`（Tauri 命令）。

`M0`（工程骨架阶段）里 `React`（前端界面）不直接访问数据库、不直接访问文件系统。

### 4.3 Node.js sidecar

`Node.js sidecar`（Node 子进程）负责后台服务骨架：

- 启动本机 `HTTP`（本机接口）服务。
- 提供 `/health`（健康检查）接口。
- 初始化 `agent`（智能体）、`tools`（工具）、`events`（事件）、`settings`（设置）目录结构。
- 连接 `SQLite`（本地数据库）。
- 返回最小可验证结果。

`M0`（工程骨架阶段）里 `sidecar`（子进程）不做完整 `agent`（智能体）推理。

### 4.4 SQLite

`SQLite`（本地数据库）负责本地状态存储：

- 初始化基础表。
- 保存最小事件记录。
- 为后续设置、会话、工具调用记录预留扩展空间。

`M0`（工程骨架阶段）里数据库只做初始化和简单写入验证。

## 5. M0 目录结构

`M0`（工程骨架阶段）直接切换到新骨架，不再保留 `Electron`（旧桌面框架）原型。

```text
src/
  app/
    main.jsx
    styles.css

src-tauri/
  src/
    main.rs
    lib.rs
  tauri.conf.json
  Cargo.toml

sidecar/
  src/
    server.mjs
    db/
    agent/
      session/
      intent/
      llm/
    tools/
      registry/
    events/
    settings/
  migrations/
    001_initial.sql
  scripts/
    migrate.mjs
    smoke-test.mjs

docs/
  technical-design-v1.md
```

需要移除的旧结构：

```text
src/main/
src/preload/
src/renderer/
```

同时移除：

- `electron`（旧桌面框架）依赖。
- `electron`（旧桌面框架）启动脚本。
- 旧 `preload / renderer`（预加载 / 渲染层）通信方式。

删除动作统一使用 `trash`（回收站删除），方便恢复。

## 6. M0 agent 骨架

`M0`（工程骨架阶段）不做完整 `agent`（智能体）推理，只建立后续可扩展结构。

参考 `docs/agent-architecture-reference.md`（agent 架构参考文档）后，`M0`（工程骨架阶段）只采用最小有用部分：

- `session`（会话）
- `tool registry`（工具注册表）
- `event stream`（事件流）
- `provider adapter`（模型适配器）

### 6.1 session

`session`（会话）表示一次用户请求或一次后台任务。

`M0`（工程骨架阶段）只定义基础字段：

```json
{
  "id": "session-id",
  "kind": "chat | system | tool",
  "status": "created | running | done | failed",
  "title": "任务标题",
  "created_at": "2026-05-02T10:00:00+08:00",
  "updated_at": "2026-05-02T10:00:00+08:00"
}
```

### 6.2 tool registry

`tool registry`（工具注册表）用于统一登记工具。

`M0`（工程骨架阶段）只需要支持注册工具定义，不需要真正执行复杂工具。

```json
{
  "name": "health.check",
  "description": "检查 sidecar 是否可用",
  "risk_level": "low",
  "enabled": true
}
```

### 6.3 event stream

`event stream`（事件流）用于记录系统状态变化。

`M0`（工程骨架阶段）只记录最基础事件：

- 应用启动。
- `sidecar`（子进程）启动。
- 数据库迁移完成。
- 健康检查请求。
- 健康检查结果。

### 6.4 provider adapter

`provider adapter`（模型适配器）用于预留 `LLM`（大模型）接入方式。

`M0`（工程骨架阶段）只定义配置结构，不真正请求模型：

```json
{
  "provider": "openai-compatible",
  "base_url": "",
  "model": "",
  "api_key_configured": false
}
```

`M0`（工程骨架阶段）的 `agent`（智能体）目标是先把边界定好，`M1`（本地 MVP 阶段）再让它真正处理用户请求。

## 7. M0 数据库最小设计

`M0`（工程骨架阶段）的 `SQLite`（本地数据库）只做初始化和最小验证。

### 7.1 数据目录

`M0`（工程骨架阶段）数据库先放项目本地目录，方便开发、查看和重建。

默认路径：

```text
.local-data/desktop-pet.sqlite
```

约定：

- `.local-data/`（本地数据目录）必须加入 `.gitignore`（Git 忽略配置）。
- 不把数据库提交到仓库。
- `M0`（工程骨架阶段）不处理多用户安装场景。
- 正式打包发布前，再切换到系统用户数据目录。

### 7.2 settings

`settings`（设置表）用于保存基础配置。

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 7.3 events

`events`（事件表）用于保存系统事件。

```sql
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT,
  metadata_json TEXT NOT NULL,
  privacy_level TEXT NOT NULL,
  created_at TEXT NOT NULL
);
```

### 7.4 schema_migrations

`schema_migrations`（迁移表）用于记录数据库迁移版本。

```sql
CREATE TABLE schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
```

`M0`（工程骨架阶段）只要求数据库能完成：初始化、迁移、写入一条事件、读取健康状态。

## 8. M0 通信链路

`M0`（工程骨架阶段）要打通一条最小链路：

```text
React → Tauri command → Node.js sidecar HTTP → SQLite
```

### 8.1 React 到 Tauri

`React`（前端界面）不直接请求 `sidecar`（子进程），而是调用 `Tauri`（桌面外壳）暴露的 `command`（命令）。

`M0`（工程骨架阶段）至少需要一个命令：

```text
sidecar_health
```

用途：

- 前端启动时检查后台是否可用。
- 返回 `sidecar`（子进程）状态和数据库状态。

### 8.2 Tauri 到 sidecar

`Tauri`（桌面外壳）启动 `Node.js sidecar`（Node 子进程），并把请求转发给 `sidecar`（子进程）的本机接口。

`sidecar`（子进程）只监听：

```text
127.0.0.1
```

`M0`（工程骨架阶段）接口：

```text
GET /health
```

返回示例：

```json
{
  "ok": true,
  "service": "desktop-pet-sidecar",
  "db": "sqlite",
  "agent": "ready"
}
```

### 8.3 sidecar 到 SQLite

`sidecar`（子进程）收到 `/health`（健康检查）后，检查数据库是否可连接，并可写入一条轻量事件。

```json
{
  "type": "health",
  "source": "system",
  "title": "sidecar health check"
}
```

### 8.4 前端显示

`React`（前端界面）收到结果后显示：

```text
sidecar 已连接
SQLite 已连接
agent 骨架已就绪
```

`M0`（工程骨架阶段）不要求实现聊天接口，只要求这条健康检查链路稳定跑通。

## 9. M0 最小任务拆分

### 9.1 清理 Electron

目标：

- 移除旧 `Electron`（旧桌面框架）依赖和启动脚本。
- 用 `trash`（回收站删除）移除旧 `Electron`（旧桌面框架）目录。

涉及：

- `package.json`（Node 项目配置）
- `src/main`（旧主进程目录）
- `src/preload`（旧预加载目录）
- `src/renderer`（旧渲染目录）

验收：

- `package.json`（Node 项目配置）中没有 `electron`（旧桌面框架）依赖。
- 没有 `electron`（旧桌面框架）启动脚本。
- 旧目录已进入回收站。

### 9.2 建 Tauri 桌面骨架

目标：

- 新增 `src-tauri`（Tauri 工程目录）。
- 创建透明、无边框、置顶窗口。
- 保证用户只能看到桌宠本体和必要气泡，看不到窗口矩形区域。
- 预留窗口移动接口，用于后续桌宠自动移动。
- 注册基础 `command`（命令）。

验收：

- `npm run dev`（启动开发应用）能启动 `Tauri`（桌面外壳）窗口。
- 桌面上不出现可见透明框、卡片框或窗口背景。
- 没有 `Rust + Cargo`（Rust 编译工具链）时，先记录为环境阻塞。

### 9.3 建 React 前端骨架

目标：

- 新增 `src/app`（React 应用目录）。
- 显示基础桌宠形象。
- 桌宠本体可作为拖动区域。
- UI 背景保持透明，不画固定卡片容器。
- 显示 `sidecar`（子进程）健康状态。

验收：

- `npm run web:build`（前端构建）通过。
- 用户视觉上只看到桌宠和气泡。

### 9.4 建 Node.js sidecar

目标：

- 新增 `sidecar`（Node 子进程目录）。
- 启动本机 `HTTP`（本机接口）服务。
- 提供 `/health`（健康检查）。

验收：

- `npm run sidecar:dev`（启动 sidecar）可启动。
- 访问 `http://127.0.0.1:端口/health`（健康检查地址）返回 `ok: true`（成功状态）。

### 9.5 接 SQLite

目标：

- 新增迁移脚本。
- 数据库默认放 `.local-data/desktop-pet.sqlite`（本地开发数据库）。
- 创建 `settings`（设置表）、`events`（事件表）、`schema_migrations`（迁移表）三张表。

验收：

- `npm run db:migrate`（数据库迁移）通过。
- `.local-data/desktop-pet.sqlite`（本地开发数据库）生成。
- `.local-data/`（本地数据目录）已加入 `.gitignore`（Git 忽略配置）。

### 9.6 打通最小链路

目标：

- `React`（前端界面）调 `Tauri`（桌面外壳）。
- `Tauri`（桌面外壳）调 `sidecar`（子进程） `/health`（健康检查）。
- `sidecar`（子进程）检查 `SQLite`（本地数据库）。
- `React`（前端界面）显示结果。

验收：

- 桌宠界面显示 `sidecar 已连接`（后台已连接）。
- 冒烟测试通过。

### 9.7 补 M0 文档

目标：

- 更新 `docs/technical-design-v1.md`（技术方案文档）。
- 记录 `M0`（工程骨架阶段）范围、目录、命令、风险。

验收：

- 文档能直接指导开发。

## 10. M0 验收标准和命令

### 10.1 验收标准

1. 应用可以启动 `Tauri`（桌面外壳）窗口。
2. `React`（前端界面）能显示基础桌宠界面。
3. `Tauri`（桌面外壳）能启动或连接 `Node.js sidecar`（Node 子进程）。
4. `sidecar`（子进程）的 `/health`（健康检查）接口可用。
5. `SQLite`（本地数据库）可以完成迁移。
6. `/health`（健康检查）能确认数据库可连接。
7. 旧 `Electron`（旧桌面框架）依赖和脚本已移除。
8. 旧 `Electron`（旧桌面框架）目录已通过 `trash`（回收站删除）移除。

### 10.2 验收命令

```bash
npm install
npm run db:migrate
npm run sidecar:dev
npm run web:build
npm run test
npm run dev
```

说明：

- `npm run db:migrate`（数据库迁移）：创建 `M0`（工程骨架阶段）基础表。
- `npm run sidecar:dev`（启动 sidecar）：启动本机后台服务。
- `npm run web:build`（前端构建）：确认 `React`（前端界面）可构建。
- `npm run test`（冒烟测试）：检查 `/health`（健康检查）和 `SQLite`（本地数据库）。
- `npm run dev`（开发启动）：启动 `Tauri`（桌面外壳）应用。

如果本机没有 `Rust + Cargo`（Rust 编译工具链），`npm run dev`（开发启动）会失败，需要先安装工具链。

## 11. Windows/macOS 平台适配

`M0`（工程骨架阶段）只做窗口基础能力，更多系统能力放到 `M1`（本地 MVP 阶段）之后。

### 11.1 Windows

后续需要适配：

- 透明无边框置顶窗口。
- 系统托盘和托盘菜单。
- 开机自启。
- 通知权限。
- 打开文件、网页和应用。
- 当前前台应用/窗口标题采集。
- `Credential Manager`（凭据管理器）保存密钥。

### 11.2 macOS

后续需要适配：

- 透明无边框置顶窗口。
- 菜单栏图标。
- 开机自启。
- 通知权限。
- 打开文件、网页和应用。
- 当前前台应用采集。
- `Keychain`（钥匙串）保存密钥。
- 辅助功能权限说明。

### 11.3 平台抽象

后续统一收敛到 `Tauri`（桌面外壳）侧的平台接口：

- `platform.getActiveWindow`（获取前台窗口）
- `platform.openPath`（打开本地路径）
- `platform.openUrl`（打开网址）
- `platform.setAutoLaunch`（设置开机自启）
- `platform.showNotification`（显示通知）
- `platform.secureStore`（安全存储）

`React`（前端界面）和 `sidecar`（子进程）不直接判断 `Windows / macOS`（Windows 系统 / macOS 系统）。

## 12. M0 风险与暂缓项

### 12.1 Rust 工具链风险

`Tauri`（桌面外壳）需要 `Rust + Cargo`（Rust 编译工具链）。

如果本机没有安装，下面命令会失败：

```bash
npm run dev
npm run build
```

`M0`（工程骨架阶段）处理方式：

- 先完成前端、`sidecar`（子进程）、数据库的独立验证。
- 安装 `Rust + Cargo`（Rust 编译工具链）后再验证 `Tauri`（桌面外壳）窗口。

### 12.2 sidecar 生命周期风险

`M0`（工程骨架阶段）先保证 `sidecar`（子进程）可以启动和响应 `/health`（健康检查）。

暂缓：

- 崩溃自动重启。
- 多端口冲突处理。
- 打包后的 `sidecar`（子进程）路径适配。

### 12.3 数据库位置风险

`M0`（工程骨架阶段）数据库放在项目本地 `.local-data/`（本地数据目录）。正式发布前需要迁移到系统用户数据目录。

正式应用阶段再考虑：

- `Windows`（Windows 系统）：`%APPDATA%\desktop-pet-ai-assistant`（Windows 用户应用数据目录）
- `macOS`（macOS 系统）：`~/Library/Application Support/desktop-pet-ai-assistant`（macOS 用户应用支持目录）

### 12.4 agent 复杂度风险

`M0`（工程骨架阶段）只搭 `agent`（智能体）骨架，不做真实推理。

暂缓：

- `LLM`（大模型）调用。
- 工具自动执行。
- 上下文压缩。
- 多 `agent`（智能体）协作。
- 权限确认完整流程。

## 13. M1 预告

`M1`（本地 MVP 阶段）再开始做真实产品闭环：

- 接入 `LLM`（大模型），但只负责意图判断和回复生成。
- 工具执行必须走 `tool registry`（工具注册表）和 `permission gate`（权限门）。
- 活动记录只做应用/窗口级，不记录键盘输入、鼠标轨迹、屏幕内容。
- 增加今日总结、文件搜索、休息提醒和设置页。

这部分不进入 `M0`（工程骨架阶段）。

## 14. M0 当前实施结果

当前 `M0`（工程骨架阶段）已完成：

- `Tauri`（桌面外壳）透明、无边框、置顶窗口。
- `React`（前端界面）基础 2D 桌宠形象。
- 桌宠只显示本体，不显示外层透明框、卡片背景或窗口边界。
- 桌宠支持右键调试状态、双击刷新后台状态、拖动移动。
- 拖动时桌宠必须完整留在屏幕内。
- `Node.js sidecar`（Node 子进程）提供 `/health`（健康检查）。
- `SQLite`（本地数据库）完成初始化、迁移和健康检查写入。
- `React → Tauri command → sidecar → SQLite`（前端到桌面外壳命令到子进程到数据库）最小链路已打通。

当前验证记录见 `docs/m0-verification.md`（M0 验证记录）。
