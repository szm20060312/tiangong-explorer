# 工程计算参考数据

收录日期为 2026-12-13。测试只使用参考数据，不运行外部程序。

## Vallado

[vallado.json](vallado.json) 使用 [AIAA 2006-6753](https://celestrak.org/publications/AIAA/2006-6753/) 的四组算例。输入截取自 [CelesTrak 官方 SGP4-VER.TLE](https://raw.githubusercontent.com/CelesTrak/fundamentals-of-astrodynamics/main/datalib/SGP4-VER.TLE) 的两行各 69 字符，包括校验位。参考状态从 [Vallado C++ 输出镜像](https://raw.githubusercontent.com/brandon-rhodes/python-sgp4/master/sgp4/tcppver.out) 读取每行前七列。原始结果 SHA-256 为 `687bf28dbe52df86e8e60ab5cb4a08d1aa3dbcaf4e63b1f7ab95f044fbe3833b`。每个卫星编号后依次为相对历元的分钟数、TEME 位置 km、速度 km/s。共 68 行，包括近地、深空、负时间和高偏心率。

## NASA NESC

[nesc08b.json](nesc08b.json) 为 NASA [2015 基准](https://nescacademy.nasa.gov/flightsim/2015) 的 [08B 非零初始角速度](https://nescacademy.nasa.gov/flightsim/2015/orbital/occ08b)。选取 [参考数据](https://nescacademy.nasa.gov/src/flightsim/Datasets/Orbit_08B_TorqueFreeRotation.zip) 中模拟器 B 的全部 481 个时刻，CSV 从 0 开始编号，保留第 0、18 至 23 列。依次是时间 s、相对惯性系的滚转俯仰偏航角 rad、本体系角速度 rad/s。姿态按 ZYX 顺序还原。这里单独核对无外力矩旋转，位置传播不影响本算例的旋转解。

惯量和质量来自[模型定义](https://nescacademy.nasa.gov/flightsim/2015/bodies)中的 [DAVE-ML 文件](https://nescacademy.nasa.gov/workshop/FlightSim/2015/models/orbital_station_inertia.dml)。三个惯性积取负号进入惯量张量非对角元素。使用 CSV 的初始俯仰角速度，避免四舍五入。

- 参考 ZIP 的 SHA-256 为 `485dfdac05b074aee2ae45de69639fa45fe505206de070fcacecfa0c80c95af1`。
- 质量属性文件的 SHA-256 为 `bdf62927d5221f3e1a9270994ee97235c39827675f24200e43c9f40c55d04086`。
