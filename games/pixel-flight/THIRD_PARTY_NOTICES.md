# 来源与修改边界

游戏原作为 Dash（@creativedash）的 UI8 Forge `fighter` / `fighterv2`，公开入口 https://remix.ui8.ai/fly 。原画面、模型、场景、教程和音效保留原作者归属。

本地vendor来自2026-11-28实际冻结的revision44浏览器模块；11模块与前一日快照SHA一致。30份音效为同一公开预览实际引用的MP3，来源与SHA保存在仓库外的source-manifest.json。

独立包装替换Forge挂载/设置界面/样式编译及带查询参数的模块导入；额外暂停/后台冻结仅修改组件生命周期接线，不改原作飞行、空战、模型或投影算法。准确变更记录见上下文及开发日志。

按用户试玩反馈，App包装覆盖默认音量为20%、关闭反向纵轴，并增加中文操作提示及保存设置迁移。冻结原配置与vendor引擎保持可追溯；这些是本地试玩偏好，不声称为原作默认值。

2026-11-28用户进一步授权音效优化：vendor/lib/sound.ts现为本地柔和混音版本，调整高频均衡、峰值压缩、分项音量及实时合成提示音。30份原始MP3文件SHA保持，未引入第三方新素材；原作冻结sound.ts另存仓库外，不能把现版混音声称为原作原样。飞行、战斗、模型与投影算法未借此修改。

随后根据“发闷”反馈减轻均衡/低通处理；组件和tutorial.ts的可见弹出/教学/操作说明文案改为中文，教程id/group/drill、训练顺序和判定流程保持。原音效与教学/组件快照另存外部，区分原作与本地修改。

阶段8按用户要求新增分类游戏设置、统一可改键、GameBoy式原生DOM/SVG掌机触控，以及所有触屏尺寸的画面长按射击与醒目视角入口。它们为本地交互改造，不声称来自原作；飞机/地形/投影/战斗判定仍复用原模块。Image Gen只制作设置与触控界面参考图，未替换原游戏美术或增加游戏图片资源。

阶段9按用户要求改为左键机炮/右键导弹、键盘独立推进、Q/E左右翻滚，并同步提示及教程；scene的roll新增可选方向参数。原触屏/手柄自动选向及既有战斗规则保留。这些操作变更为本地修改。

新增配乐《Space Battle》由 MintoDog 创作，作者页面标注 CC0 1.0。本地 `space-battle.mp3` 从作者提供的 OGG（44.1 kHz / 256 kbps）转码为 44.1 kHz / 160 kbps 并对齐原混音响度。[曲目及许可](https://opengameart.org/content/space-battle)

2026-11-29 的 `flight-cannon.mp3`、`flight-cannon-tail.mp3`、`flight-roll.mp3` 与 `flight-altitude-cue.mp3` 由本项目用振荡器与带通噪声合成，未使用第三方录音。生成脚本 `make-flight-cues.py` 位于外部试玩证据目录。

2026-11-29 的 `kenney-*.mp3` 衍生自 Kenney 的《Sci-Fi Sounds》1.0（CC0 1.0）。已核对作者亲自发布的页面与原始压缩包内的 `License.txt`。原始包 SHA-256 为 `119340f351a5098ad814f78719438c0da355a9ce8a4c8a3af6a8d48aa3d49e04`。处理包括取样、淡入淡出、分频、轻压缩及 MP3 编码。原包、哈希与重制脚本 `prepare-kenney-cues.py` 保存在外部试玩证据目录的 `flight-cc0` 下。[Kenney 发布页](https://kenney.nl/assets/sci-fi-sounds) · [作者上传页](https://opengameart.org/content/sci-fi-sounds)

| 本地文件 | 原包文件 |
| --- | --- |
| `kenney-boost.mp3` | `thrusterFire_000.ogg` |
| `kenney-manual-thrust.mp3` | `spaceEngineLarge_002.ogg`、`thrusterFire_002.ogg`，剪辑脚本为 `render-manual-thrust.sh` |
| `kenney-roll.mp3` | `thrusterFire_004.ogg` |
| `kenney-missile.mp3` | `thrusterFire_003.ogg` |
| `kenney-eject.mp3` | `thrusterFire_001.ogg` |
| `kenney-rescue-approach.mp3` | `spaceEngineSmall_003.ogg` |
| `kenney-rescue-seat.mp3` | `impactMetal_002.ogg` |
| `kenney-rescue-canopy.mp3` | `doorClose_002.ogg` |
| `kenney-rescue-thrust.mp3` | `spaceEngineSmall_002.ogg` |

目前用途是用户要求的本地研究和复刻试玩；没有将其声称为MIT等标准开源作品，原作者及音效的再发布许可仍需确认。尚未接入或部署舰队官网。

2026-11-29 用户确认作者允许本项目使用并授权非商业舰队官网发布。官网版由本次独立试玩迁入。
