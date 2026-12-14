# 星远舰队官网

星远（GVY / Galactic Voyagers）正式官网。名称和 Logo 锁定区使用“星远”，介绍、招募与对外口语使用“星远舰队”。

项目是 HTML、CSS、原生 ES Modules 与 GSAP 组成的静态站，包含三款按需加载的小游戏、同域像素飞行共享榜及 macOS 本地相册发布器。React/Vite 用于发布器和第二款游戏的构建，不将官网改成常驻 Node 服务。

## 项目身份

| 项目 | 位置或职责 |
| --- | --- |
| 仓库 | `B1ndoX/gvy-official-site`，正式分支 `main` |
| 正式域名 | https://www.gvyvoyagers.vip/ 、https://gvyvoyagers.vip/ |
| 托管 | Tencent Cloud EdgeOne Pages / Makers |
| 唯一发布目录 | `dist/`，由 `npm run build` 生成 |
| 运行环境 | `.node-version` 为版本权威；`.nvmrc`、package 引擎、EdgeOne 配置及实际进程必须一致 |
| 独立子站 | 蓝图站、维科洛站只由本仓库提供导航入口，不由本仓库维护或部署 |

## 文档导航

每类信息只维护一处，其他文件通过链接引用。

| 要查什么 | 阅读入口 |
| --- | --- |
| 项目硬规则、接手顺序 | [AGENTS.md](AGENTS.md) |
| 模块职责、生命周期、工程约束 | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 本地验证、发布、监控、回滚 | [OPERATIONS.md](OPERATIONS.md) |
| 当前正式版本、本地工作、待办、限制 | [上下文.md](上下文.md) |
| 开发过程、已发布版本、撤回方案、验证证据 | [CHANGELOG.md](CHANGELOG.md) |
| 像素飞行与共享榜 | [游戏说明](games/pixel-flight/README.md) 和 cloud-functions/api/flight-leaderboard.js |
| 第二款游戏使用与开发 | [游戏说明](games/ship-battle/README.md) |
| 第二款数据与调参规则 | [BALANCE.md](games/ship-battle/docs/BALANCE.md) |
| 第二款测试方法与统计边界 | [TESTING.md](games/ship-battle/docs/TESTING.md) |
| 相册发布工具 | [发布器说明](tools/gallery-publisher/README.md) |
| 第一款原作素材与来源 | [arena-artwork.md](docs/arena-artwork.md) |

本机外部入口为 `/Users/bindox/Documents/项目交接文档/舰队官网相关.md`，只负责定位以上文件。早期原文及整理前快照保存在同目录的 `舰队官网历史记录.md`，不作为当前操作规则。

## 首次启动

需要 Git、项目指定的 Node/npm；完整媒体检查需要 FFmpeg，相册发布器还需要 macOS 的 `sips`。已有环境只有在依赖变化时才重新安装。

```bash
npm run check:node
npm ci --ignore-scripts
npm run build
npm run check:dist
node scripts/preview-server.mjs --port 8001
```

打开 http://127.0.0.1:8001/ 。预览服务仅监听本机，提供 Range、ETag/304 和项目安全头；它不能证明公网速度或 EdgeOne 边缘命中。更多验证命令见运行手册。

## 目录边界

| 路径 | 内容 |
| --- | --- |
| `index.html`、`404.html`、`member-brawl.html` | 正式页面入口 |
| `assets/` | 正式样式、脚本、图像、媒体和自托管浏览器资源 |
| `games/ship-battle/` | 第二款游戏源码、公开素材和已验证运行包 |
| `config/production-media.json` | 现役及兼容视频的唯一白名单 |
| `scripts/`、`tests/` | 构建、校验、监控和自动验证 |
| `tools/gallery-publisher/` | 本地相册发布器，不进入官网产物 |
| `.github/workflows/` | Verify、Production Monitor、RSI Member Sync |
| `docs/`、`design-qa.md` | 专项参考与历史 QA；引用时核对日期和适用范围 |

正式发布必须得到用户授权，并按运行手册经过原必需 CI 与 EdgeOne 构建。当前版本和最新发布证据统一见项目上下文；不要从历史文案推断线上状态。

## 三站Node版本

三站按同一准确Node版本维护，以各仓库`.node-version`为数值权威；`.nvmrc`、package/锁文件根engines、EdgeOne、Actions及实际进程须一致。发布与私有云日志验收边界见项目上下文。
