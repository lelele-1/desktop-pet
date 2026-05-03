# M0 验证记录

## 当前结论

`M0`（工程骨架阶段）已完成可运行骨架：`React`（前端界面）、`Tauri`（桌面外壳）、`Node.js sidecar`（Node 子进程）和 `SQLite`（本地数据库）最小链路已打通。

## 已完成内容

- 桌面窗口：透明、无边框、置顶，只显示桌宠本体。
- 桌宠交互：右键显示调试状态，双击刷新后台状态，拖动时保持完整留在屏幕内。
- 后台服务：`sidecar`（子进程）监听 `127.0.0.1:43117`（本机地址和端口），提供 `/health`（健康检查）。
- 数据库：默认使用 `.local-data/desktop-pet.sqlite`（本地开发数据库），已加入 `.gitignore`（Git 忽略配置）。
- 骨架目录：已建立 `agent`（智能体）、`tools`（工具）、`events`（事件）、`settings`（设置）等基础目录。
- 开发启动：`npm run dev`（开发启动）会同时启动 `sidecar`（子进程）和 `Tauri`（桌面外壳），并自动补充本机 `Rust`（Rust 工具链）路径。

## 验证命令

已通过：

```bash
npm run db:migrate
npm run web:build
npm run test
cargo check --manifest-path src-tauri/Cargo.toml
```

人工验证：

- 用户确认桌宠显示状态正确。
- 用户确认左键、右键、双击和拖动行为符合当前约定。

## 当前限制

- `M0`（工程骨架阶段）只做健康检查链路，不做真实聊天、总结、文件搜索、提醒。
- `SQLite`（本地数据库）使用 `node:sqlite`（Node 内置 SQLite），当前 Node 会把它标记为实验能力；脚本已用 `--no-warnings`（不显示警告）避免干扰开发输出。
- `npm run dev`（开发启动）会长期运行，关闭桌宠窗口或终端后才结束。

