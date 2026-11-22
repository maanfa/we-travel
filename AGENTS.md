# AGENTS.md

给在本仓库里工作的 AI 代理看。人要看的是 [README.md](README.md) 和 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 项目是什么

本地跑的个人旅行规划工具。Vue 3 + Vite + TypeScript 前端，Hono 服务端，数据是 JSON 目录加图片，没有数据库、没有账号、没有云。

## 动手之前

1. 读 `README.md` 的「开发」段和 `CONTRIBUTING.md`
2. 改 `packages/core` 或 `packages/cli` 之前，确认服务会被重启
3. 看清这次改动属于哪个模块：`apps/web/src/views/Trip.vue` 的 MODULES 是 `timeline / graph / place / transport / lodging / ledger / activity / note`

## 服务与端口

```bash
pnpm serve -- -p 7801 --data data                     # 主数据，改这里就是改真实数据
pnpm serve -- -p 7802 --data .tmp/preview-data        # 预览数据，随便写
pnpm dev                                              # 前端 5173，/api 代理 127.0.0.1:7788
```

- 端口 7788 是默认，7801/7802 是测试用
- 改了 `packages/core`、`packages/cli`，必须重启进程才生效，热更新只管前端
- 不要在 `data/` 里造测试数据。要试就开 `.tmp/` 下的新目录
- 不要 `rm -rf` 别人正在用的目录，换新名字

## 验证标准

提交前至少跑：

```bash
pnpm lint         # oxlint
pnpm fmt:check    # oxfmt 只检查不改
pnpm typecheck
pnpm e2e          # 需要 7801 与 7802 在跑，期望 18/18 + 7/7
```

改完格式用 `pnpm fmt` 落盘，别手动对齐。

界面改动还要手动看三种情况：桌面浅色、桌面深色、390 宽窄屏。深色切换在右上角，aria-label 是「切换到深色」/「切换到浅色」。

写探针脚本用 `playwright-core`，`channel: 'msedge'`，脚本放 `.tmp/probe-*.mjs`，截图放 `shots/`（不提交）。

## 代码规则

- TypeScript 全量 strict，不用 `any`；确实需要时收窄到具体类型
- 格式和 lint 交给 oxfmt / oxlint（配置 `.oxfmtrc.json`、`.oxlintrc.json`）：两空格、单引号、无分号、尾随逗号、LF；提交前跑 `pnpm fmt` 与 `pnpm lint`，不要手工排版
- 新增可写字段要三处同步：`packages/core/src/types.ts`、`packages/core/src/store.ts` 的清洗逻辑、API 的 patch 处理。漏一处会静默丢字段
- 新图标放进 `apps/web/src/assets/icons/`，由 `apps/web/src/icons.ts` 的 `import.meta.glob` 自动加载，不要手写 import 列表
- 不轻易加依赖。前端现有 Vue 3、reka-ui、Tailwind、MapLibre、lucide-vue-next；服务端只有 Hono
- 改数据结构才升 `schemaVersion`，并且必须写迁移；只加字段不升

## 文档分工

- `README.md` — 面向使用者：仓库结构、对外产物、怎么装怎么用。不要往里塞开发过程和待办
- `CONTRIBUTING.md` — 面向开发者：环境、流程、约定、发布
- `AGENTS.md` — 面向 AI：边界、验证、禁区
- 改动影响使用方式时，同步改 README；不要只写 changelog

## 数据安全

- `data/` 是真实行程，包含酒店确认号、票价、地址。截图、日志、回复里不要贴出真实姓名和订单号
- 不要把 `data/`、`.tmp/`、`dist/`、`node_modules/`、`shots/` 提交进仓库
- 导出/导入走 ZIP，路径用绝对路径，不要假设当前目录

## 发布

```bash
pnpm release       # 产物在 dist/package/ 与 dist/*.tgz
```

版本号四处同改：`package.json`、`packages/core/package.json`、`packages/cli/package.json`、`apps/web/package.json`。预发布必须带 tag（`npm publish --tag rc`），同版本号发过就锁死。
包名约定：内部子包一律 `@maanfa/wetravel-*`（`-core` / `-cli` / `-web`，根包 `wetravel-workspace`），对外发布的只有 `@maanfa/wetravel`——它是 `npm publish` 的名字，由 `scripts/release.mjs` 的 `PUBLISH_NAME` 覆写，不是 `packages/cli` 的包名。命令是 `wetravel`，别写成 `npx wetravel`（npx 按包名找）。

## 发版日志

`CHANGELOG.md` 是唯一的发版日志，不要再单开 `RELEASE-*.md`。

- 章节按 minor 分：`## 1.0`、`## 1.1`。**只有 major 或 minor 变了才新开一章**（1.0.0 → 1.1.0 新开 `## 1.1`；1.1.0 → 2.0.0 新开 `## 2.0`）。
- 版本写在章节内的小节里：`### 1.0.0-rc1`、`### 1.0.1`、`### 1.0.0`。预发布（rc / beta）与 patch 都挂在所属 minor 下，不单独开章。
- 小节标题带日期：`### 1.0.0-rc1 — 2026-11-23`。
- 内容按 **新增 / 变更 / 修复 / 移除** 分组，只写使用者和开发者需要知道的事，不抄 commit。
- 发版流程固定为：改版本号 → 写 CHANGELOG → `pnpm release` → `npm publish --tag <tag>`。漏更新 CHANGELOG 不算发版完成。

## 不要做

- 不要在没被要求时重构架构、换技术栈、升级大版本依赖
- 不要为了让测试通过而放宽 `pnpm typecheck` 或删测试用例
- 不要在 `packages/core` 和 `apps/web` 里各写一份同样的业务规则，规则只放 core
- 不要伪造验证结果。没跑的命令就说没跑
