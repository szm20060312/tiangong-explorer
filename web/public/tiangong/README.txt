天宫学习素材包

从 tiangong-t.glb 开始。在 Blender 中选择“文件 → 导入 → glTF 2.0”，或在 Three.js 中用 GLTFLoader 加载。模型的网格与贴图全部内嵌。三舱 T 字构型含 7 个网格、43,475 个三角形。

怎样拆装
在模型树 Station 下，Tianhe、Wentian、Mengtian 是三个可单独移动和旋转的分组。每个实验舱的太阳翼都跟随舱体。移动分组时保留网格本身的缩放，它承担顶点量化解码。整个空间站一起移动时，移动 Station。
Tianhe 下有 Port_Forward、Port_WentianSide、Port_MengtianSide 三个空节点，可作为教学吸附点。本地 +Z 指向端口外侧。问天、梦天两个分组的原点在它们各自的连接端附近。位置取自上游模型的示意布局。两个图侧端口用于真实构型示意，也可以在沙盒中自行更改配对规则。

一键切换
presets.json 给出 inline（一字）、elbow（L 字）、tee（T 字）三套主舱段姿态。坐标是相对于 Station 的米制场景坐标。rotation 用 glTF 的 [x, y, z, w] 四元数。预设只表示历史主舱段的位置，太阳翼展开状态没有随任务阶段变化，来访飞船也没有纳入预设。它们可以作为网页按钮的数据源。在下列代码中，station 是 GLTFLoader 返回的 gltf.scene，preset 是 presets.json 中的一项。

  for (const name of ['Wentian', 'Mengtian']) {
    const group = station.getObjectByName(name)
    const pose = preset[name]
    group.visible = pose.visible
    if (pose.visible) {
      group.position.fromArray(pose.translation)
      group.quaternion.fromArray(pose.rotation)
    }
  }

素材范围
parts/ 收录发布包的 10 个独立 GLB 原件，包含三舱舱体、天和节点舱、三组太阳翼、两种停靠位置的神舟以及天舟。整站示例使用其中 7 件。独立原件按部件局部坐标保存，分开导入后不会自动排列为整站。浏览器模型用于外观和装配学习，舱内空间需另建。

署名与来源
原作 tianGong，作者 w29572227（https://sketchfab.com/w29572227）
https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77
署名 4.0 国际（CC BY 4.0） https://creativecommons.org/licenses/by/4.0/

John Morris 在 @johnmorrisdotca/uchusen-rockets 0.39.0 中对原作进行了减面、按部件校准比例、拆分舱段与来访飞船、简化太阳翼并为各部件烘焙贴图。此次选用的上游版本已省略原图中的旗帜和机构标志。
https://github.com/johnmorrisdotca/uchusen-rockets
https://cdn.jsdelivr.net/npm/@johnmorrisdotca/uchusen-rockets@0.39.0/dist/model/tiangong.js

本包保留 10 个原件和其中的署名。组装示例重新组织了三舱的节点层级，根据模型可见支座微调了两个实验舱太阳翼的位置和桅杆根部，添加了示意端口和构型预设。上述微调仅用于展示。模型与组装改编按 CC BY 4.0 提供，许可证全文见 LICENSES/CC-BY-4.0.txt。上游软件的 MIT 声明随包保留。公开展示时请保留原作者、改编者、来源与许可链接，并注明自己的后续修改。例如：

  tianGong © w29572227，CC BY 4.0。John Morris 减面、拆分并制作贴图，本项目组合舱段、调整太阳翼连接并添加教学对接口。原作与许可见上方链接。

网页版另按原来的翼展和分节补全了神舟、天舟模型的太阳翼表面。蓝色电池网格和金色背面为自制教学材质，同样按 CC BY 4.0 提供。

历史构型参考
问天前向对接 https://www.cmse.gov.cn/xwzx/202207/t20220725_50405.html
问天转位 https://www.cmse.gov.cn/xwzx/202209/t20220930_50861.html
梦天转位 https://www.cmse.gov.cn/xwzx/202211/t20221103_51224.html
