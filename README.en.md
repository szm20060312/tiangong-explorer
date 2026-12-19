# Tiangong Explorer · China Space Station

[简体中文](README.md) · **English**

[Explore](web/knowledge/en/observe.md) · [History](web/knowledge/en/history.md) · [Build](web/knowledge/en/build.md) · [Simulate](web/knowledge/en/simulate.md) · [Launch in English](https://szm20060312.github.io/tiangong-explorer/?lang=en)

Explore Tianhe, Wentian and Mengtian in 3D, replay the station's assembly, build a design and run experiments on a copy. This browser application uses TypeScript, Three.js and WebGL 2. It runs locally without an account.

![English view of the T configuration with module labels, lengths and Earth in the background](docs/qa/bilingual/en/panorama.png)

[Open in English](https://szm20060312.github.io/tiangong-explorer/?lang=en) · [中文版](https://szm20060312.github.io/tiangong-explorer/?lang=zh) · [Lite mode](https://szm20060312.github.io/tiangong-explorer/?lang=en&quality=lite) · [Orbit comparison guide](https://szm20060312.github.io/tiangong-explorer/?lang=en&guide=experiment)

## Choose a language

Select **EN** in the top bar, or **中文** to switch back. The switch keeps the camera, selected module, build preview and active simulation in place. The browser remembers a manual choice when local storage is available. An explicit language in the URL takes priority. With neither, the app starts in Simplified Chinese.

| Open | Append to the site's base URL |
| --- | --- |
| English or Simplified Chinese | `?lang=en` or `?lang=zh` |
| English with the lightweight model | `?lang=en&quality=lite` |
| Orbit comparison guide | `?lang=en&guide=experiment` |
| [Open Build directly](https://szm20060312.github.io/tiangong-explorer/?lang=en&mode=build) | `?lang=en&mode=build` |
| Mengtian's relocation in the timeline | `?lang=en&event=18` |

## Explore, build and simulate

Drag to orbit, scroll or pinch to zoom, then select a module, label or solar array. The book icon opens the [knowledge base](docs/qa/bilingual/en/knowledge.png) for the active workspace. Press `/` to search. On a phone, use the [module list](docs/qa/bilingual/en/narrow.png) and [flight panel](docs/qa/bilingual/en/narrow-flight.png).

| Workspace | What you can do |
| --- | --- |
| [Explore](web/knowledge/en/observe.md) | Switch between overview, zenith, nadir and side views. Inspect ports and dimensions, enter a cabin or press `V` to hide the tools. |
| [History](web/knowledge/en/history.md) | Search [52 events](docs/qa/bilingual/en/history.png) from the launch of Tianhe to Shenzhou 24 docking. View the vehicles on station and follow the original sources. |
| [Build](web/knowledge/en/build.md) | Drag a vehicle to a free port, add a [six-port node](docs/qa/build-20261219/node-en.png) for more branches, [preview a connection](docs/qa/bilingual/en/attach.png) or operate a [robotic arm](web/knowledge/en/cabin.md). |
| [Simulate](web/knowledge/en/simulate.md) | Use free flight or ten training missions. Manage orbit, attitude, power, life support and supplies. Pause to copy the resulting layout into a new design. |

## Try a complete exercise

1. From the T configuration, choose **Copy to Build**. Drag a **Tianzhou cargo vehicle** to Tianhe's aft port and release when the check mark appears. On a touchscreen, drag by the arrows at the top left of the thumbnail, or tap the thumbnail, tap a plus sign and confirm.
2. Choose **Simulate**. Check that the preview shows four objects and three links. Keep **Free flight** and the built-in orbit, then create the mission.
3. Open **Orbit comparison** in the [flight dashboard](docs/qa/bilingual/en/flight.png). Clear all perturbations, run one two-body period, then enable J₂ alone. Inspect the differences at the same elapsed times.

![Orbit comparison with a selectable time series and separate data exports](docs/qa/bilingual/en/experiment.png)

The [experiment guide](web/knowledge/en/experiment.md) explains the model assumptions and signed components. A separate example uses the standard three-module station. Download its [samples CSV](docs/qa/refactor/orbit-comparison.csv) or [experiment JSON](docs/qa/refactor/orbit-comparison.json) for analysis.

Import the [sample design](docs/qa/build-20261219/node-station.json) under **Build tools → Manage designs → Import**. It has eight objects, seven connections and nine free ports. The six-port nodes are original teaching concepts.

**Scope.** The simulator combines published figures, derived quantities, estimates and concept models. Its fixed orbit sample is not live telemetry. Differences between models do not establish accuracy against observations. Use it for education and research exercises only, never for flight control. See [data and sources](web/knowledge/en/evidence.md).

**Saves.** Designs and mission checkpoints use separate IndexedDB stores for the current browser profile and origin. Both languages use the same files. Export JSON before changing devices, browsers, domains or ports. A telemetry CSV or experiment JSON cannot restore a mission. See [saves and troubleshooting](web/knowledge/en/files.md).

## Run locally

Install Node.js 26 and use a WebGL 2 browser. From the repository root, run the following commands. On Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
cd web
npm ci
npm run dev
```

Open the URL printed by Vite and append `?lang=en`. In the [local cold-start check](docs/qa/bilingual/checks.json), the English interface transferred 39.55 MB on High and 3.77 MB on Lite. Choose **Use Lite now** during a slow download, or start with `?lang=en&quality=lite`.

## Development and checks

Run these commands from `web/`.

```sh
npm run docs:check
npm test
npm run build
npm run preview
```

Vite writes the static site to `web/dist/`. Serve it over HTTP. Relative asset paths support hosting at a subdirectory. Set `CHROME_PATH` to a local Chromium-based browser or install Playwright Chromium with `npx playwright install chromium` before running browser tests.

```sh
npm run test:browser -- --workers=1
npm run test:audit -- --workers=1
npm run test:subpath -- --workers=1
npm run docs:search -- orbit epoch
npm run experiment:verify -- ../docs/qa/refactor/orbit-comparison.json
```

The [localization layer](web/src/i18n) handles presentation. Keep identifiers, physics commands and checkpoint fields stable in both languages. English articles live under [web/knowledge/en](web/knowledge/en). When the event data change, run `node scripts/history-index.ts` to regenerate both static archives. Use `node scripts/history-index.ts --check` to check for drift.

For maintainers, the [project knowledge base](docs/知识库/README.md), [architecture](docs/知识库/架构与数据流.md), [localization guide](docs/知识库/双语界面.md) and [development manual](docs/开发手册.md) are in Chinese.

## Credits and releases

The station adapts [tianGong by w29572227](https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The project calibrated dimensions, separated the modules and visiting vehicles and added instructional ports and interiors. The earlier learning package uses John Morris's reduced model.

[Model credits](web/public/tiangong/README.en.txt) · [Additional vehicles](web/public/tiangong/extensions/README.en.txt) · [Environment and licenses](web/public/orbit/README.en.txt) · [Public v3.0.0 source](https://github.com/szm20060312/tiangong-explorer/tree/v3.0.0) · [Release verification](https://github.com/szm20060312/tiangong-explorer/actions/runs/49118124811)
