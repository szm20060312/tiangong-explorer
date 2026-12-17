Tiangong Explorer · Models and data

Station and visiting vehicles
The original tianGong model by w29572227 is licensed under CC BY 4.0.
https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77
https://sketchfab.com/w29572227
https://creativecommons.org/licenses/by/4.0/

The project adapted the hulls, visiting vehicles, solar arrays, materials and decals. The models were reoriented, scaled and separated into controllable groups. The project added docking references, animated transitions, interactive hatches and instructional interiors. Port and interior positions are approximations. The model adaptations retain CC BY 4.0.

The Lite meshes preserve the group hierarchy, hatches and markings. The High meshes provide detailed geometry for individual modules and visiting vehicles. Both use meshoptimizer compression. The build script is web/scripts/build-display-models.mjs.

Dimension references
Tianhe, 16.6 m    https://www.cmse.gov.cn/xwzx/zhxw/202105/t20210507_47814.html
Wentian, 17.9 m   https://www.cmse.gov.cn/xwzx/202207/t20220729_50472.html
Mengtian, 17.88 m https://www.cmse.gov.cn/fxrw/mengtian/mtjj/202211/t20221106_51275.html
The maximum hull diameter used for each main module is 4.2 m.

Extensions and robotics
See extensions/README.en.txt for Xuntian, Mengzhou and the three concept modules. Arm lengths and joint counts follow public descriptions. Grapple fixtures, joint travel and automated motion planning are teaching estimates.
https://www.cmse.gov.cn/xwzx/202401/t20240108_54902.html

Orbit and environment
The built-in CelesTrak sample is NORAD 48274, retrieved on 2026-12-13 with epoch 2026-12-12 09:50:17.673792 UTC.
https://celestrak.org/NORAD/elements/gp.php?CATNR=48274&FORMAT=json
For textures, stars, Earth orientation and library notices see ../orbit/README.en.txt.
Simulations include engineering assumptions and conceptual designs for education and research only. Review parameter sources under Layout in Simulate.

Learning assets
The legacy tutorial uses John Morris's adaptation in @johnmorrisdotca/uchusen-rockets 0.39.0. It reduces and separates meshes, calibrates scale, simplifies arrays, bakes textures and removes flags and agency markings. This project combined the three modules, adjusted the array supports and added teaching ports.
https://github.com/johnmorrisdotca/uchusen-rockets/tree/v0.39.0

For the full model license and the legacy upstream software notice, see LICENSES/CC-BY-4.0.txt and LICENSES/MIT.txt.
