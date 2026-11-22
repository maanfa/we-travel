# 参与开发

先读 [README.md](README.md) 的「开发」一节，环境准备好了再往下看。

## 本地起服务

两个终端：

```bash
pnpm install
pnpm serve        # 终端 A：API 与静态文件，默认 7788
pnpm dev          # 终端 B：前端 5173，/api 代理到 7788
```

平时改界面用 5173。想看构建后的真实行为，用 `pnpm build` 之后只跑 `pnpm serve`，打开 7788。

## 改代码的流程

1. 先跑一遍 `pnpm typecheck`，确认起点是干净的
2. 改代码。界面在 `apps/web`，数据层在 `packages/core`，接口和静态服务在 `packages/cli`
3. 跑 `pnpm fmt` 排版，`pnpm lint` 查问题，再跑 `pnpm typecheck`
4. 改了界面或交互，跑 `pnpm e2e`（需要 7801 与 7802 两个服务在跑，见下）
5. 手动看一遍浅色和深色，窄屏（390 宽）也看一遍

## 端到端测试

`pnpm e2e` 会依次跑 `scripts/e2e-core.mjs` 和 `scripts/e2e-data.mjs`，用系统里的 Edge，不起服务。跑之前把两个服务准备好：

```bash
# 终端 A：主数据
pnpm serve -- -p 7801 --data data

# 终端 B：预览数据（测试会写这个目录）
pnpm serve -- -p 7802 --data .tmp/preview-data
```

端口可以用环境变量换：`WT_PORT`（默认 7802）、`WT_REAL_PORT`（默认 7801）。

## 代码约定

- TypeScript 全量 strict，不用 `any` 糊过去；确实需要时写窄类型收口
- 格式和 lint 用 oxfmt / oxlint，规则写在 `.oxfmtrc.json`、`.oxlintrc.json`：两空格缩进、单引号、无分号、尾随逗号、LF 换行。改完代码跑 `pnpm fmt` 自动排版，`pnpm lint` 查问题
- 图标是 SVG 文件，放 `apps/web/src/assets/icons/`，由 `apps/web/src/icons.ts` 用 `import.meta.glob` 自动加载，加新图标直接丢文件
- 组件在 `apps/web/src/components/`，通用 UI 在 `components/ui/`，视图在 `views/`
- 服务端对可写字段有白名单。加字段要同时改 `packages/core/src/types.ts`、`packages/core/src/store.ts` 的清洗逻辑和 API 的 patch 处理，否则保存时会被静默丢掉
- 改了 `packages/core` 或 `packages/cli` 必须重启 `pnpm serve`，热更新只覆盖前端

## 数据结构

- 一趟行程一个目录，默认在 `~/.wetravel/data/trips/<tripId>/`
- `trip.json` 存整个行程，图片与导出文件在旁边
- `schemaVersion` 用于升级迁移，加字段不升版本，改结构才升，记得写迁移
- 真实数据在 `data/`，跑测试请在 `.tmp/` 下开新目录，不要往 `data/` 写

## 地铁数据

`apps/web/src/data/metro/<城市>.json` 是站点与线路配色，加城市就加一个文件并在 `index.ts` 注册。

```bash
pnpm metro:check      # 校验字段、颜色格式、站名重复
pnpm metro:preview    # 生成一份离线色卡 HTML，肉眼核对
```

## 提交

- 一次提交做一件事，说明写清楚「改了什么、为什么」
- 涉及界面的改动，附上浅色与深色的截图
- 不要把 `data/`、`.tmp/`、`dist/` 里的东西提交进来

## 发布

```bash
pnpm release          # 构建前端、编译 core/cli、打 bundle，产物在 dist/
```

发到 npm 之前：

1. 改版本号（`package.json`、`packages/*/package.json`、`apps/web/package.json` 四处一起改）
2. 写 [CHANGELOG.md](CHANGELOG.md)：版本写在所属 minor 章节下的小节里，例如 `## 1.0` → `### 1.0.0-rc1 — 2026-11-23`；只有 major 或 minor 变了才新开章，规则见 [AGENTS.md](AGENTS.md) 的「发版日志」
3. `pnpm release`
4. 在 `dist/package/` 里 `npm publish --tag rc`（预发布必须带 tag，否则会盖掉 latest）
5. `npx @maanfa/wetravel@rc serve` 验一遍

`dist/package/package.json` 由 `scripts/release.mjs` 生成，不要把工作区的 `package.json` 直接发上去。
