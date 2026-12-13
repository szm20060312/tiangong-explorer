# 天宫 · 中国空间站交互模拟系统

[在线体验 v3.0.0](https://szm20060312.github.io/tiangong-explorer/) · [建造与舱内操作](docs/v3.0建造与操作.md) · [模拟任务指南](docs/v3.0任务与设备操作指南.md) · [开发与发布进度](docs/v3.0开发进度.md) · [正式版本](https://github.com/szm20060312/tiangong-explorer/tree/v3.0.0) · [发布验证](https://github.com/szm20060312/tiangong-explorer/actions/runs/49118124811)

首页保留 T 字全景。点舱体或标注选舱，拖动画面环绕，滚轮或双指缩放。可直接进入天和，也可以选中问天或梦天后进入实验舱。点击右上角问号查看操作提示和资料。

![T 字全景与舱段选择](docs/qa/v3.0/ui/panorama.png)

| 模式 | 可以做什么 |
| --- | --- |
| [历史回放](docs/qa/v3.0/ui/history.png) | 从天和入轨到神舟二十四号对接，按年份和任务查阅 [52 个事件](docs/历史事件清单.md)，查看每次变动的来源、端口和在站舱船 |
| [自由建造](docs/qa/v3.0/ui/builder.png) | 从空白或历史构型开始，添加、拖动和对接舱段，使用[机械臂](docs/v3.0机械臂.md)抓取、转移和安装载荷 |
| [运行模拟](docs/qa/v3.0/ui/flight.png) | 以独立副本自由运行或执行十个任务。观察[地球与轨道](docs/qa/v3.0/ui/orbit.png)，调整姿态和轨道，管理电力、生命保障、故障与补给 |

方案与检查点自动保存在本机。换设备前请导出 JSON，见[存档与迁移](docs/v3.0存档与迁移.md)。站点无需账号，计算在浏览器里完成。仿真含推导值、估算参数与概念构型，供研究和科普使用，不能用于实际飞行控制。

## 本地运行

安装 Node.js 26 后，在仓库根目录打开 PowerShell，运行下面三条命令。

```powershell
Set-Location web
npm.cmd ci
npm.cmd run dev
```

用支持 WebGL 2 的浏览器打开终端显示的地址。

## 开发与验收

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
