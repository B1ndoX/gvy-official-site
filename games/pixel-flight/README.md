# 像素飞行

源码来自用户授权非商业发布的 Dash / UI8 Forge fighterv2，来源与声音许可见 THIRD_PARTY_NOTICES.md。

开发使用 Node 24.18.0，在本目录安装锁文件依赖并运行 npm run dev。更新官网运行包，在仓库根执行 npm run game:flight:build，提交 runtime 与 runtime-manifest.json。官网构建校验源码和运行包摘要后复制运行包。

默认 F 切换第一人称、第三人称与俯视，Shift 推进，左键机炮、右键导弹，Q/E 翻滚。设置和键位保存在当前浏览器。

共享榜通过同域 /api/flight-leaderboard 访问 Cloud Function。命名空间 flight-leaderboard 由 EdgeOne Blob SDK 自动创建，使用强一致读取。每个战绩写独立对象，避免并发覆盖。成绩由玩家客户端申报，用于娱乐排行。

发布前备份标签为 backup-production-before-pixel-flight-20261129。备份包括旧官网源码与 dist，本地证据不进入官网产物。
