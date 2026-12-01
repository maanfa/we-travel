# wetravel

自用的旅行规划工具。本机跑一个服务，电脑浏览器做规划，手机浏览器查看当前行程。

没有账号，没有云端同步。数据就是本机上的一个目录，拷走就带走。

## 仓库结构

```
apps/web          前端：Vue 3 + Vite + TypeScript
packages/core     行程数据层：读写、校验、ZIP 导入导出
packages/cli      CLI 与本地服务（Hono），打包时内置前端文件
scripts           构建、发布、端到端测试、地铁数据校验
data/             本机行程数据（JSON 目录，不提交）
screenshots/      README 用图
```

## 对外产物

| 产物                                 | 说明                                                       |
| ------------------------------------ | ---------------------------------------------------------- |
| npm 包 `@maanfa/wetravel`            | 命令行工具，`wetravel` 启动服务并提供 WebUI        |
| `dist/maanfa-wetravel-1.0.0-rc3.tgz` | 打包好的安装包，零运行时依赖，约 6 MB；`pnpm release` 生成 |
| `packages/cli/dist/web`              | 前端构建产物，已经打进上面那个安装包                       |

每个版本做了什么、已知限制，见 [CHANGELOG.md](CHANGELOG.md)。

## 用来做什么

一次旅行放在一个「行程」里：

- **时间线** — 按天铺开，几点在哪一站，一眼看到整天节奏
- **路线** — 起点、沿途城市、终点的顺序，可拖拽调整
- **地点** — 城市下的机场、车站、酒店、景点、餐饮，配一张全国地图
- **交通** — 机票登机牌、高铁票、市域轨道分段、打车，都按票面样子排
- **住宿** — 住几晚、地址、谁订的、确认号，同一家酒店可拆多张订单
- **记账** — 按类型、按人、按实付人三种口径汇总，自动汇总交通和住宿
- **出行** — 每天吃什么、玩什么，可贴照片
- **备忘** — 零散提醒

## 用起来

### 安装

先装 Node.js 24 或更新版本，再任选一种包管理器安装预发布版：

```bash
bun add -g @maanfa/wetravel@rc
pnpm add -g @maanfa/wetravel@rc
npm install -g @maanfa/wetravel@rc
```

Yarn Classic（1.x）支持全局安装：`yarn global add @maanfa/wetravel@rc`。Yarn 2 及以上没有 `yarn global`，可在项目目录运行 `yarn add @maanfa/wetravel@rc`，再用 `yarn wetravel` 启动；也可用 `yarn dlx @maanfa/wetravel@rc` 临时运行。

### 启动

```bash
wetravel                         # 默认端口 7788
wetravel -p 8080 --data D:/trips  # 指定端口和数据目录
```

也可以显式写 `wetravel serve`。启动后终端会打印本机地址及可用的局域网地址。手机和电脑连同一局域网后，在首页打开「手机」面板，扫码或复制配对链接，只读查阅行程。

- 默认数据目录：`~/.wetravel/data`（Windows 是 `C:\Users\你\.wetravel\data`）
- 想换目录用 `--data`，指向任何空目录即可，第一次启动会自动建好结构
- 查当前数据目录：`wetravel where`

### 界面

**首页**有三个视图，按习惯切。卡片适合看整体，列表适合多趟行程排期，树状适合按状态分组。

![首页卡片视图](screenshots/home-cards.png)
![首页列表视图](screenshots/home-list.png)

**时间线**是打开行程后的默认页。左边时间轴，右边每一站的内容，住宿会标「入住 / 续住 / 退房」。

![时间线](screenshots/trip-timeline.png)

**路线**把城市顺序画出来，起点到终点，闭环会画一条虚的回程线。

![路线](screenshots/trip-route.png)

**地点**按城市分块，右边一张中国地图，标出每座城市的位置和停留日期。

![地点](screenshots/trip-place.png)

**交通**按票面排。机票是登机牌，高铁是 12306 的蓝白样式，打车和公交是常用的路线卡片。

![交通](screenshots/trip-transport.png)

**住宿**一张卡看全，多张订单会在卡里逐条列出每晚价格和谁付的钱。

![住宿](screenshots/trip-lodging.png)

**记账**自动汇总交通和住宿，手写的账目再加进去。三种口径切换：按类型、按人、按实付人。

![记账](screenshots/trip-ledger.png)

**出行**记每天吃和玩，可以给每一站贴照片。

**手机**上打开同一份数据，模块变成横向可以滑的一排，地点模块是地图贴在底部、卡片和地点分开滚。

![手机上查看](screenshots/mobile-place.png)

**深色模式**在右上角切换，跟着系统配色也认。

![深色模式](screenshots/trip-timeline-dark.png)

### 导出与分享

- 首页「导出」把一趟行程打包成 ZIP，含图片
- 「导入」认这个 ZIP，换电脑时用它搬数据
- 首页「手机」出一个二维码，手机扫码进同一份数据。局域网访问是只读的，要写只能在这一台电脑上改
- 命令行也能导：`wetravel export --trip <id>`、`wetravel import <zip>`

### Windows 手机连不上

手机和电脑处于同一可信局域网，但手机浏览器也打不开电脑上的 WeTravel 时，可用管理员 PowerShell 放行入站。此规则只适用于 Windows 的专用网络配置和本地子网，不用关闭防火墙。

```powershell
New-NetFirewallRule -DisplayName "WeTravel 7788 局域网" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 7788 -RemoteAddress LocalSubnet -Profile Private
```

如果启动时指定了其他端口，把命令里的 `7788` 换成实际端口。放行后用手机浏览器访问电脑端显示的局域网地址，再重试配对。

## 开发

### 环境

- Node.js ≥ 24 (LTS)
- pnpm 12
- 不需要数据库，没有外部服务
- Windows / macOS / Linux 通用；开发与验证都在 Windows 上做的，另外两个平台没有跑过测试矩阵

前端 Vue 3 + Vite，服务端 Hono，数据是 JSON 文件加图片，打在同一个进程里。

### 起开发环境

```bash
pnpm install
pnpm dev          # 前端 5173，/api 代理到 7788
pnpm serve        # 另开一个终端，起服务端
```

### 常用命令

| 命令               | 作用                                    |
| ------------------ | --------------------------------------- |
| `pnpm typecheck`   | TypeScript 类型检查（全仓库）           |
| `pnpm build`       | 构建前端 + 编译 core/cli                |
| `pnpm e2e`         | 端到端测试，需要 7801/7802 两个服务在跑 |
| `pnpm release`     | 打发布包，输出到 `dist/`                |
| `pnpm metro:check` | 校验地铁站点数据                        |

### 注意

- 改了 `packages/core` 或 `packages/cli`，要重启 `pnpm serve` 才生效，热更新只管前端
- 服务端对可写字段有白名单，新增字段要同时在 `packages/core` 和接口里放行，否则保存会静默丢掉
- `data/` 里是本机真实数据，跑测试或截图用另一个目录，别写进去

### 技术细节

- 前端：Vue 3、Vite、TypeScript、Tailwind、reka-ui、MapLibre（离线省市轮廓）
- 后端：Hono、Node 原生 HTTP，静态文件与 API 同端口
- 数据：一趟行程一个目录，`trip.json` 加图片；校验用 schemaVersion 迁移
- 发布包：esbuild 打成单文件，无运行时依赖

## 贡献

改动流程、代码约定、提交与发布步骤见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

MIT，见 [LICENSE](LICENSE)。
