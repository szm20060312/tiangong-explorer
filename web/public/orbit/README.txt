天宫 · 太空环境数据与授权

全景背景 overview.webp 由 web/scripts/render-overview.mjs 在浏览器中离线渲染。采用下列地球纹理和 HYG 星点，叠加演示星点、程序化云层与大气散射。该静态背景为示意，不表示观测方向或实时地理位置。派生背景按 CC BY-SA 4.0 提供，署名 Tiangong Explorer contributors、Solar System Scope 和 David Nash / Astronexus。

地球日景、夜景、云层 2K，日景、夜景 8K
Solar System Scope · https://www.solarsystemscope.com/textures/
CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/
使用原始贴图。页面实时合成日夜、反照、云层偏移和大气效果。地表与云层为静态资料，不代表实时天气。

恒星目录 hyg.json
David Nash / Astronexus HYG Database v4.1
https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT
筛选视星等不大于 6.25 的 6681 颗恒星，去除太阳，保留赤经、赤纬、视星等、色指数。缺失色指数填 0.5。
派生目录采用 CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/ · HYG-LICENSE.txt

IERS Bulletin A · USNO finals2000A.all
https://maia.usno.navy.mil/products/daily.htm
摘录 MJD 51544 至 61756 的极移与 UT1−UTC，标记预报行。超出范围时显式提示采用近似值。
地球定向及日月星历采用 @tsastro/tsofa 18.1.0，详见 TSOFA-LICENSE.txt。保留原版库及 IAU SOFA 许可说明。
通用摄动数据传播使用 satellite.js 7.2.0，详见 SATELLITE-LICENSE.txt。
数据生成脚本位于 art/environment.py 和 art/earth_orientation.py。
