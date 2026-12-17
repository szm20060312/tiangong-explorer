# Saves and troubleshooting

## Where files are stored

Designs and checkpoints live in separate IndexedDB databases for this browser profile and site origin. Changing browser, port, domain or device can hide existing saves. Export files before clearing site data.

Build saves confirmed changes automatically. Simulate saves after creation, key actions, pauses and leaving the mission. It also refreshes an automatic checkpoint during flight. A crash or power loss can discard unfinished writes.

## Export, import and restore

- **Designs** use JSON under Manage designs in Build. Valid v2 files are copied to v3.
- **Missions** use Save JSON under Log. Open Simulate to restore a local checkpoint or import JSON. Restored missions start paused.
- **Telemetry CSV, parameter JSON and experiment results** are analysis files. They cannot replace a complete mission checkpoint.

If local saving fails, keep the page open and export the design or checkpoint. If import fails, keep the original file, confirm its type and version and retry with the latest valid copy.

## Loading problems and performance

Check WebGL 2 support and hardware acceleration. Select **Reload** if the base model fails to load. If one detailed mesh fails, its Lite version stays visible. **Retry HD** requests only missing details.

High quality is the default. During a slow HD download, select **Use Lite now** and switch back later. Add `?quality=lite` to the URL to start with smaller assets. **Auto** adjusts detail using distance and device load. Quality does not change connections or physics.

## Recover controls and shortcuts

Press `V` or `Esc` to restore hidden tools. To focus the model, select the canvas. Press `?` to open the guide or `/` to search. These shortcuts are disabled while you type in a field.
