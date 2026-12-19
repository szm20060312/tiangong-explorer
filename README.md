# 天宫 · 中国空间站交互模拟系统

**简体中文** · [English](README.en.md)

[项目知识库](docs/知识库/README.md) · [操作指南](docs/操作指南.md) · [开发手册](docs/开发手册.md) · [重构与验收记录](docs/重构记录.md) · [在线体验](https://szm20060312.github.io/tiangong-explorer/?lang=zh)

从天和、问天和梦天组成的 T 字全景出发，观察舱段、回放建设历程、搭建自己的空间站，再用构型副本做轨道和资源实验。项目采用 TypeScript、Three.js 和 WebGL 2，模拟在浏览器内运行，无需账号。

![中文版模型观察界面，显示三舱、长度标注和地球背景](docs/qa/bilingual/zh/panorama.png)

[打开中文版](https://szm20060312.github.io/tiangong-explorer/?lang=zh) · [Open in English](https://szm20060312.github.io/tiangong-explorer/?lang=en) · [流畅模式](https://szm20060312.github.io/tiangong-explorer/?lang=zh&quality=lite) · [轨道实验指南](https://szm20060312.github.io/tiangong-explorer/?lang=zh&guide=experiment)

## 选择语言

默认显示简体中文。点右上角 **EN** 切换英文，点 **中文** 切回。当前的视角、选舱、建造预览和模拟任务会保留。浏览器会记住手动选择，网址中明确指定的语言优先。知识库内也可切换语言。

| 打开方式 | 加在站点地址后的参数 |
| --- | --- |
| 中文 / 英文 | `?lang=zh` / `?lang=en` |
| 英文流畅模式 | `?lang=en&quality=lite` |
| 英文轨道实验指南 | `?lang=en&guide=experiment` |
| [直接进入自由建造](https://szm20060312.github.io/tiangong-explorer/?lang=zh&mode=build) | `?lang=zh&mode=build` |
| 中文梦天转位事件 | `?lang=zh&event=18` |

## 从模型开始

拖动画面环绕，滚轮或双指缩放。点舱体或标注选舱，打开构型数据，或进入舱内。点书本图标查看[当前模式的指南](docs/qa/bilingual/zh/knowledge.png)，按 `/` 搜索。另见[手机全景](docs/qa/bilingual/zh/narrow.png)和[手机模拟仪表](docs/qa/bilingual/zh/narrow-flight.png)。

| 模式 | 可以做什么 |
| --- | --- |
| [模型观察](web/knowledge/observe.md) | 切换全景、背地侧、向地侧和侧面，读取[舱船数据](docs/qa/refactor/ui/data.png)，进入舱内或按 `V` 专注观察 |
| [历史回放](web/knowledge/history.md) | 从天和入轨到神舟二十四号对接，在 [52 个事件](docs/历史事件清单.md)中按日期、编号或端口检索，查看[事件依据和构型变化](docs/qa/bilingual/zh/history.png) |
| [自由建造](web/knowledge/build.md) | 从模型库[拖放对接](docs/qa/build-20261219/dock.png)，用[六向节点舱](docs/qa/build-20261219/node-detail.png)扩展分支。也可点选预览、[按接口接入](docs/qa/bilingual/zh/attach.png)或使用[机械臂](web/knowledge/cabin.md)移载 |
| [科学模拟](web/knowledge/simulate.md) | 使用构型副本自由运行或执行十个任务，管理姿态、电力、生命保障与补给。可做[轨道对照实验](web/knowledge/experiment.md)，暂停后复制当前布局回建造 |

## 做一次完整练习

1. 在全景点“复制到自由建造”。把天舟货运飞船拖到天和后向口，出现对勾再松手。触屏上拖动[缩略图左上角的箭头](docs/qa/build-20261219/mobile.png)，或点缩略图再点加号，检查预览并确认。
2. 点“科学模拟”，核对起始构型是 4 个舱船、3 处连接。保持自由运行和内置轨道，创建任务。
3. 从[仪表总览](docs/qa/bilingual/zh/flight.png)打开[轨道对照实验](docs/qa/bilingual/zh/experiment.png)，先关闭全部摄动计算一圈，再单独启用 J₂ 比较。仓库另有标准三舱构型的[采样 CSV](docs/qa/refactor/orbit-comparison.csv) 和[实验 JSON](docs/qa/refactor/orbit-comparison.json)供复算。

方案与检查点自动保存在当前浏览器中。换设备、域名或端口前请[导出 JSON](web/knowledge/files.md)。中英文共用同一份存档格式。仿真含[推导值、估算参数与概念构型](web/knowledge/evidence.md)，供研究和科普使用，不能用于实际飞行控制。

## 本地运行

想试试多分支构型，可在“建造工具 → 方案管理 → 导入”打开[节点舱拓展练习 JSON](docs/qa/build-20261219/node-station.json)。[示例构型](docs/qa/build-20261219/node.png)包含 8 个舱船、7 处连接和 9 个空闲接口。节点舱是项目原创教学模型。

维护者请先查看[本地开发与版本管理](docs/开发手册.md#本地开发与版本管理)和[项目归档与恢复](docs/开发手册.md#项目归档与恢复)。

安装 Node.js 26 后，在仓库根目录打开 PowerShell，运行下面三条命令。

```powershell
Set-Location web
npm.cmd ci
npm.cmd run dev
```

用支持 WebGL 2 的浏览器打开终端显示的地址。[本地冷启动测试](docs/重构记录.md#2026-12-17--双语验收)中，中文版高清首屏传输约 39.51 MB，流畅版约 3.73 MB。网络较慢时可点“先用流畅模型”，或给网址加 `?quality=lite`。构建静态站点请在 `web/` 运行 `npm.cmd run build`，输出位于 `web/dist/`。

## 开发与验收

[架构与数据流](docs/知识库/架构与数据流.md) · [双语界面维护](docs/知识库/双语界面.md) · [模型口径与复现](docs/知识库/模型口径与实验复现.md) · [按改动选择测试](docs/知识库/变更与验收.md)

在 `web/` 执行 `npm.cmd run docs:check`、`npm.cmd test` 和 `npm.cmd run build`。操作知识以 [web/knowledge](web/knowledge) 内的 Markdown 为源，站内阅读器按需载入。开发约定和验证记录保存在 [docs](docs)。

用 `npm.cmd run docs:search -- 轨道 对照` 在本地查找相关章节。用 `npm.cmd run experiment:verify -- ../docs/qa/refactor/orbit-comparison.json` 复算样例。子目录部署前可运行 `npm.cmd run test:subpath -- --workers=1`。

## v3.0 发布基线

[正式版本](https://github.com/szm20060312/tiangong-explorer/tree/v3.0.0) · [发布验证](https://github.com/szm20060312/tiangong-explorer/actions/runs/49118124811) · [建造与舱内操作](docs/v3.0建造与操作.md) · [模拟任务指南](docs/v3.0任务与设备操作指南.md)

[v3.0 完整开发计划](docs/v3.0完整开发计划.md) · [节点进度](docs/v3.0开发进度.md) · [工程仿真设计手册](docs/v3.0工程仿真系统设计手册.md) · [任务操作](docs/v3.0任务与设备操作指南.md)

[功能与验收索引](docs/v3.0功能与验收索引.md)按模块列出入口、实现、测试文件与证据范围。另见[轨道与姿态计算](docs/v3.0轨道与姿态.md)、[参数来源表](docs/v3.0物理参数与公开资料.md)、[扩展资产与许可](docs/v3.0资产与许可.md)和[集中测试与发布报告](docs/v3.0集中测试与发布报告.md)。

## v2.0 基线

[完整开发计划](docs/完整开发计划.md) · [阶段进度与验收凭据](docs/阶段进度.md) · [存档与恢复](docs/方案文件.md) · [模型资产](docs/模型资产清单.md)

- [开发手册](docs/开发手册.md) 说明代码入口、端口解算、动画、镜头、资产重建和测试命令。
- [发布验收](docs/发布验收.md)记录 v2.0.0 的自动化回归、[Android 与 iPhone 性能](docs/发布验收.md#开发分支的真机结果)和[真机操作结果](docs/发布验收.md#2026-12-12--真机操作验收)。
- [开发路线图](docs/开发路线图.md)列出产品目标、复测要点和 24 周学习计划。[构型预览教程](docs/构型预览教程.md)使用减面模型，在独立目录从零搭建预览器。

## 模型与资料

- [下载原作 glTF 压缩包](免费学习素材/tianGong-sketchfab.zip) · [旧版减面学习素材包](免费学习素材/tiangong-learning-models.zip) · [舱内还原清单](docs/舱内还原清单.md)

桌面外观采用 w29572227 的 *tianGong*。本项目按公开尺寸校准舱体，将舱段和来访飞船拆成可独立操作的部件，并添加教学对接口。入门教程使用的旧版学习素材包源自 John Morris 的减面改编。[完整署名与来源](web/public/tiangong/README.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)
