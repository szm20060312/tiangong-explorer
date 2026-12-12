中国空间站交互模拟系统 · 模型与数据署名

扩展资产目录 extensions/README.txt 包含巡天、近地版梦舟、扩展舱、能源舱和补给舱的来源、许可与设计范围。
机械臂按公开展长和关节数制作刚性教学模型，抓取座、关节行程和自动规划为项目估算。https://www.cmse.gov.cn/xwzx/202401/t20240108_54902.html
轨道示例为 2026-12-13 收录的 CelesTrak NORAD 48274 轨道根数，历元 2026-12-12 09:50:17.673792 UTC。https://celestrak.org/NORAD/elements/gp.php?CATNR=48274&FORMAT=json
仿真含工程假设和推测设计，限研究及科普使用。运行模拟的“构型”页可查看参数来源。

三维原作 tianGong
作者为 w29572227。模型按 CC BY 4.0 授权。
This work is based on "tianGong" (https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77) by w29572227 (https://sketchfab.com/w29572227) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

交互版的改动
lite/ 下的模型基于同一套校准资产减面，按电池片拟合太阳翼，保留舱口、标识及分组。detail/ 下按舱船拆分高清外观，两档使用 meshoptimizer 压缩，沿用上述作者和 CC BY 4.0 许可。生成脚本为 web/scripts/build-display-models.mjs。
本项目使用原作的舱体、来访飞船、太阳翼、材质和表面贴花，调整朝向和比例，将网格按所属舱段或飞船重新分组。教学对接点、历史构型切换、可操作的舱门及教学舱内空间由本项目接入。模型改编按 CC BY 4.0 提供。对接口和内景的局部位置为教学近似。
三舱长度校准采用天和 16.6 米、问天 17.9 米、梦天 17.88 米，最大舱体直径均为 4.2 米。尺寸依据：
天和 https://www.cmse.gov.cn/xwzx/zhxw/202105/t20210507_47814.html
问天 https://www.cmse.gov.cn/xwzx/202207/t20220729_50472.html
梦天 https://www.cmse.gov.cn/fxrw/mengtian/mtjj/202211/t20221106_51275.html

太空环境单独署名见 ../orbit/README.txt，包含 Solar System Scope 贴图、HYG 恒星目录、地球定向数据和计算库许可。

学习素材包
仓库的“免费学习素材/tiangong-learning-models.zip”用于旧版入门教程。John Morris 在 @johnmorrisdotca/uchusen-rockets 0.39.0 中对原作减面、分件、校准比例、简化太阳翼、烘焙贴图并移除旗帜和机构标志。本项目对该学习包另行组合三舱、调整太阳翼支座并添加教学对接口。学习包内保留改编署名和许可。
https://github.com/johnmorrisdotca/uchusen-rockets/tree/v0.39.0

目录内 LICENSES/CC-BY-4.0.txt 为模型许可全文，LICENSES/MIT.txt 为旧版上游软件声明。仓库的“免费学习素材/tianGong-sketchfab.zip”保存了作者在 Sketchfab 发布的 glTF 下载包及其原始署名。
