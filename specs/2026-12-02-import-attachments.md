# 修复：导入 ZIP 丢图片、导出 ZIP 不含图片

- 日期：2026-12-02
- 状态：已修复，已在 npm 的 1.0.0-rc2 发布并验证

## 背景

用户把 `@maanfa/wetravel@1.0.0-rc1`（bun 全局安装）在本机跑起来，`wetravel import` 导入桌面备份后，页面里 4 张照片全部 404：

```
GET /api/trips/<tripId>/attachments/<filename> 404
```

`~/.wetravel/data/trips/<tripId>/` 下只有 `trip.json`、`items.json`，没有 `attachments/`。

## 根因

`packages/core/src/zip.ts` 两端都只处理 JSON：

- `exportTrips()` 只写 `trips/<id>/trip.json` 与 `trips/<id>/items.json`，附件目录从不打包；
- `importArchive()` 只识别 `ENTRY_RE`（`trips/<id>/(trip|items).json`），ZIP 里即使有 `attachments/*.jpg` 也直接忽略。

于是：官方导出 → 无图；手工打了含图 ZIP → 导入仍丢图。items 里的 `photo` 字段只存文件名，服务端按 `data/trips/<id>/attachments/<file>` 取，文件缺失即 404。

## 方案

1. `exportTrips()`：遍历 `trips/<id>/attachments/`，逐个读入并写入 ZIP 的 `trips/<id>/attachments/<name>`。
2. `importArchive()`：
   - 新增 `ATTACHMENT_RE = /^trips\/([A-Za-z0-9_-]+)\/attachments\/([A-Za-z0-9][A-Za-z0-9._-]*)$/`，先按源行程 id 归集附件字节；
   - 写 `trip.json` / `items.json` 后，把附件写入**新行程目录**（副本重映射 id 时也跟着走），`fs.mkdir(recursive)` + `fs.writeFile`。
3. 安全与上限：
   - 文件名白名单正则，杜绝 `../` 路径穿越；
   - 单趟最多 `MAX_ATTACHMENTS = 200` 个附件；
   - 读目录遇 `ENOENT` 视为无附件（老数据没有该目录也正常）。

## 改动文件

```
packages/core/src/zip.ts     + readAttachments()、ATTACHMENT_RE / ATTACHMENT_NAME_RE、导出与导入两处
package.json                 version → 1.0.0-rc2
packages/core/package.json   version → 1.0.0-rc2
packages/cli/package.json    version → 1.0.0-rc2
apps/web/package.json        version → 1.0.0-rc2
CHANGELOG.md                 新增 1.0.0-rc2 段
```

## 验证

```bash
pnpm build:core && pnpm build:cli

# 1) 导入含图 ZIP → 附件落盘
node packages/cli/bin/wetravel.js import "桌面备份.zip" --data .tmp/attach-check
#   entries: [ 'attachments', 'items.json', 'trip.json' ] / attachments: 10

# 2) 再导入一次（副本） → 副本也带图
#   导入副本也包含 10 张附件

# 3) 导出 → ZIP 内 13 条（trip/items/manifest + 10 附件）
node packages/cli/bin/wetravel.js export --data .tmp/attach-check --out .tmp/export-check.zip
```

## 兼容性

- 老版本导出的「无附件 ZIP」仍可导入，行为不变（只是没图）。
- 新版本导出的 ZIP 可被旧版本导入，旧版本会忽略 `attachments/`（图丢失，与旧行为一致）。

## 待办

- [x] 代码修复与本地验证
- [x] `pnpm release` 生成 rc2 安装包
- [x] rc2 已发布到 npm
- [x] 从 npm 安装 rc2 后，用测试目录验证备份图片可恢复
- [ ] 考虑给 `import` 增加「目标已存在同名行程时提示」的可选参数（未排期）
