# 中国空间站交互模型

在浏览器里查看天宫三舱和来访飞船。切换构型可观看问天、梦天的对接与转位。你也可以手动换口，再从天和开门穿进实验舱。

[在线体验](https://szm20060312.github.io/tiangong-explorer/) · [操作指南](docs/操作指南.md)

默认显示 T 字。想看建造过程，先点“一字”，再点“跳过动画”到达起点，然后点“T 字”。拖动可接管镜头，WASD 移动，Q/E 升降。手机点“移动”展开方向键。

## 本地运行

安装 Node.js 26 后，在仓库根目录打开 PowerShell，运行下面三条命令。

```powershell
cd web
npm.cmd ci
npm.cmd run dev
```

用支持 WebGL 2 的浏览器打开终端显示的地址。

## 开发与验收

- [开发手册](docs/开发手册.md) 说明代码入口、端口解算、动画、镜头、资产重建和测试命令。
- [发布验收](docs/发布验收.md) 记录 2026 年 12 月 5 日上线的 [PR #1](https://github.com/szm20060312/tiangong-explorer/pull/1)。合并前 65 项通过，部署后 27 项浏览器复测通过。当前高清版仍待手机真机验收。
- [开发路线图](docs/开发路线图.md) 列出待办和 24 周学习计划。[构型预览教程](docs/构型预览教程.md) 使用减面模型，在独立目录从零搭建预览器。

## 模型与资料

- [下载原作 glTF 压缩包](免费学习素材/tianGong-sketchfab.zip) · [旧版减面学习素材包](免费学习素材/tiangong-learning-models.zip) · [舱内还原清单](docs/舱内还原清单.md)

桌面外观采用 w29572227 的 *tianGong*。本项目按公开尺寸校准舱体，将舱段和来访飞船拆成可独立操作的部件，并添加教学对接口。入门教程使用的旧版学习素材包源自 John Morris 的减面改编。[完整署名与来源](web/public/tiangong/README.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)
