# 中国空间站交互模型

在浏览器里亲手拆装天和、问天和梦天，重现空间站的建造构型，再从连接好的舱门进入内部。项目按单人学习、零现金预算设计，使用 TypeScript、Vite、Three.js、Blender 和 glTF 2.0。

[打开公开网站](https://szm20060312.github.io/tiangong-explorer/) · [真实设备性能记录入口](https://szm20060312.github.io/tiangong-explorer/?benchmark=1)

[版本验收与恢复说明](docs/发布验收.md) · [三舱还原范围与资料缺口](docs/舱内还原清单.md)

| 想做的事 | 从哪里开始 |
| --- | --- |
| 安排接下来半年的学习和开发 | [24 周开发路线图](docs/开发路线图.md) |
| 实现端口吸附、自由拼装和舱内漫游 | [开发手册](docs/开发手册.md) |
| 今天先把真实模型跑起来 | 按本页“第一次运行”操作 |

## 现在有什么

- [免费学习素材包](免费学习素材/tiangong-learning-models.zip) 含可直接加载的三舱组合模型、10 个独立部件、三套历史姿态和许可证。[查看模型预览](免费学习素材/tiangong-preview.png)
- 组合模型 `tiangong-t.glb` 为 949,344 字节，7 个网格，共 43,475 个三角形。两个实验舱能独立移动，太阳翼跟随所属舱体。三份 Blender 舱内模型按需加载，可以打开双侧舱门，从天和分别穿进问天和梦天。
- 点船名可在三舱空间站上单独展示该飞船，同时高亮并显示它的停靠口。通过“历史全貌”选择日期，可在同一视角比较 2022 年 11 月 29 日的三舱两船和次日的三舱三船。[历史构型依据](web/public/tiangong/history.html)
- [二维构型草图](visualizations/tiangong-configurations.html) 可参考选舱、分离和占用反馈。三维页面支持环绕和历史构型切换，也可以点舱体、点太阳翼或在列表中选择舱段，查看该构型下的连接位置。[三维页面入口](web/src/main.ts) · [舱段拾取与高亮](web/src/selection.ts)

## 第一次运行

**当前装配练习。** 打开“装配工具”，在舱段列表选择问天，点击“分离”。沿 X 轴移动后，选择天和前向端口，点击“预览对接”查看青色姿态，再确认。自动对齐会尝试四个滚转方向避开其他舱段的太阳翼。需要复位时直接点“T 字”。游离组合可用轴手柄拖动或按钮精调。

在 `web/` 执行 `npm.cmd test` 验证端口解算、占用和自由组合。安装 Playwright Chromium（`npx.cmd playwright install chromium`）后，运行 `npm.cmd run test:browser` 验证生产构建。也可用 `CHROME_PATH` 指定本机 Chrome 可执行文件。

在页面网址后加 `?benchmark=1` 可记录当前设备的三轮环绕帧时。保持页面在前台，下载记录并另记设备型号、电源模式。真实设备数据与自动化窄屏测试分别保存。

**舱口近景。** 选中舱段，在装配工具里点“近看接口”。接近时按需载入密封圈、螺栓、舱门和把手，移远后切回外观模型。端面是教学示意，可用 Blender 4.5 LTS 从项目根目录运行 `blender --background --factory-startup --python art/build_hatch.py` 重新生成。[Blender 建模脚本](art/build_hatch.py)

**穿舱体验。** 点“进入天和”，选择问天侧停泊口并到门前。依次打开本侧和对侧舱门，邻舱资源加载后可用 W 向前穿过，或点“穿过舱门”。在 T 字构型下也可从天和进入梦天。各舱的“参观”列表提供观察点及资料出处。用同样的 Blender 命令运行 `art/build_interiors.py` 可重建舱室资产。[舱内还原清单](docs/舱内还原清单.md)

本节的验收动作是用鼠标环绕整站，依次点“一字”“L 字”“T 字”，看问天换口和梦天出现。桌面浏览器需支持 WebGL 2。示例以 Node.js 26 LTS、Three.js r187 和 Windows PowerShell 为基线。第一次安装需要联网，模型和贴图都放在项目本地。[Node.js 版本说明](https://nodejs.org/en/about/previous-releases) · [Vite 入门](https://vite.dev/guide/)

**运行当前项目。** 在项目根目录打开 PowerShell，执行以下命令，再打开终端显示的网址。当前工作区已安装依赖。在另一台电脑上首次运行时，先在 `web/` 执行 `npm.cmd ci`。下文三步供在空目录复现最初的构型预览。学习点选时请直接使用当前项目里的源码。

```powershell
Set-Location -LiteralPath .\web
npm.cmd run dev
```

### 1. 建立应用并解压素材

从包含本 README 的目录运行。已有应用和锁文件时，可以直接在 `web/` 中运行 `npm.cmd ci` 来恢复依赖。

```powershell
npm.cmd exec --yes --package=create-vite@9.4.0 -- create-vite web --template vanilla-ts --no-interactive --no-immediate
Set-Location -LiteralPath .\web
npm.cmd install --save-exact three@0.187.0
npm.cmd install --save-dev --save-exact @types/three@0.187.0
Expand-Archive -LiteralPath '..\免费学习素材\tiangong-learning-models.zip' -DestinationPath '.\public\tiangong'
```

### 2. 写入三个文件

将模板的 `web/index.html` 替换成下面的内容。三个原生按钮既能点按，也能用键盘触发。

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>中国空间站 · 构型预览</title>
  <style>
    body { margin: 0; color: #edf3fa; background: #101721; font: 1rem/1.5 system-ui, sans-serif; }
    main { height: 100dvh; display: grid; grid-template-rows: 1fr auto; }
    canvas { display: block; width: 100%; height: 100%; min-height: 0; touch-action: none; }
    footer { padding: .6rem 1rem; display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
    button { min-height: 44px; padding-inline: .9rem; }
    button[aria-pressed="true"] { font-weight: bold; outline: 2px solid #72bcff; }
    a { color: #a5d7ff; }
  </style>
</head>
<body>
  <main>
    <canvas id="view" aria-label="中国空间站三维外观，可拖动环绕和缩放"></canvas>
    <footer>
      <button value="inline" disabled>一字</button>
      <button value="elbow" disabled>L 字</button>
      <button value="tee" disabled>T 字</button>
      <span id="status" role="status">正在加载三舱模型…</span>
      <a href="./tiangong/README.txt">模型署名</a>
    </footer>
  </main>
  <script type="module" src="/src/main.ts"></script>
</body>
</html>
```

将 `web/src/main.ts` 替换成下面的代码。它直接读取素材包里的名字和姿态。正式版会把按钮接入连接关系的更新流程，见开发手册。

```ts
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

type Pose = { visible: false } | {
  visible: true
  translation: [number, number, number]
  rotation: [number, number, number, number]
}
type Preset = { date: string; Wentian: Pose; Mengtian: Pose }

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('footer button'))

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x101721)
  scene.add(new THREE.HemisphereLight(0xe6f1ff, 0x666870, 1.7))
  const sun = new THREE.DirectionalLight(0xfff4dc, 2.2)
  sun.position.set(-12, 18, 22)
  scene.add(sun)

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const controls = new OrbitControls(camera, canvas)
  controls.target.set(0, 14, 0)
  controls.enableDamping = true
  function resize() {
    const width = Math.max(canvas.clientWidth, 1)
    const height = Math.max(canvas.clientHeight, 1)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  const distance = 90 / Math.min(camera.aspect, 1)
  camera.position.copy(controls.target).addScaledVector(
    new THREE.Vector3(0.38, 0.35, -1).normalize(), distance
  )
  controls.update()

  const assets = import.meta.env.BASE_URL + 'tiangong/'
  const [gltf, response] = await Promise.all([
    new GLTFLoader().loadAsync(assets + 'tiangong-t.glb'),
    fetch(assets + 'presets.json')
  ])
  if (!response.ok) throw new Error('presets.json 加载失败')
  const presets: Record<string, Preset> = await response.json()
  scene.add(gltf.scene)

  function show(key: string) {
    const preset = presets[key]
    for (const name of ['Wentian', 'Mengtian'] as const) {
      const group = gltf.scene.getObjectByName(name)
      if (!group) throw new Error('模型缺少分组 ' + name)
      const pose = preset[name]
      group.visible = pose.visible
      if (pose.visible) {
        group.position.fromArray(pose.translation)
        group.quaternion.fromArray(pose.rotation)
      }
    }
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.value === key))
    }
    status.textContent = preset.date + ' · 主舱段构型'
  }

  show('tee')
  for (const button of buttons) {
    button.disabled = false
    button.addEventListener('click', () => show(button.value))
  }
  renderer.setAnimationLoop(() => {
    controls.update()
    renderer.render(scene, camera)
  })
}
start().catch(error => { status.textContent = '加载失败。' + String(error) })
```

新建 `web/vite.config.ts`。相对资源路径能让这个单页应用部署到仓库子目录。

```ts
import { defineConfig } from 'vite'

export default defineConfig({ base: './' })
```

### 3. 本地验收

在 `web/` 中运行开发服务器，打开终端显示的网址。

```powershell
npm.cmd run dev
```

第一次应看到三舱 T 字组合。点“一字”后只有天和与前向的问天可见，点“L 字”后问天移到侧面，点“T 字”梦天回到另一侧。用 Tab、Enter 和空格再操作一次。在浏览器网络面板里，确认两份请求 `tiangong-t.glb`、`presets.json` 都成功，点“模型署名”可读到作者与许可。

发布前在另一个终端进入 `web/`，构建并打开终端给出的预览地址。以后将 `package-lock.json` 与源码一起保存。

```powershell
npm.cmd run build
npm.cmd run preview
```

若模型请求出现 404，先检查 `web/public/tiangong/tiangong-t.glb` 有没有多嵌套一层文件夹。若显示 WebGL 上下文创建失败，检查目标浏览器的 WebGL 2 支持和图形加速。

**2026-12-01 验证记录。** 在独立的临时工程中，以上示例使用 Node.js 26.13.1、Vite 8.4.0、Three.js 0.187.0 通过了类型检查和生产构建。在 Chrome 的开发服务器根路径、生产文件的 `/learn/` 子路径分别验证了实际画面、三个构型按钮和署名页。生产测试用了 390 像素宽的视口。真实手机的帧率、触控手感和内存使用留到路线图中的真机验收。Vite 提示主脚本超过默认分块阈值，本次构建约 638 kB，gzip 后约 159 kB。后续可用这组数字比较加入内景前后的首屏体积。

## 署名

三维原作 *tianGong* 出自 w29572227。John Morris 完成了减面、分件和贴图，本项目组合三舱、微调太阳翼连接，添加教学用端口和构型。网页中的署名入口应随公开版本一起发布。完整说明和许可证在压缩包中。[原作](https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77) · [上游项目](https://github.com/johnmorrisdotca/uchusen-rockets) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)

网页里的两艘神舟和天舟五号保留了素材包的太阳翼尺寸、分节和支架，并补全正反面。蓝色电池网格与金色背板为教学示意。在已安装 NumPy、Pillow 的 Python 环境运行 `python art/repair_visitor_arrays.py` 可从原素材包重新生成三份飞船 GLB。

