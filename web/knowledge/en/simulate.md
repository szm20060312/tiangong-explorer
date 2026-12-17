# Scientific simulation

## Create your first mission

1. Choose a layout and open **Simulate**. **Free flight** uses a copy of the current model, historical event or design. Numbered missions use their own preset scenarios.
2. Check the vehicle and link counts, crew size, initial orbit and UTC start time. Start with the built-in sample. Altitude, inertial speed and two-body period update as you edit. Review any warnings about perigee or extrapolation.
3. Select **Create mission**. When ready, select **Step +1 s** to inspect the readings. Then run, change the time scale or pause.
4. Open **Log** to export a checkpoint and telemetry. When comparing runs, record the layout, epoch, initial state, parameters and intervention times.

## Initial orbit and time

The built-in Tianhe OMM is a fixed sample. When importing TLE or OMM JSON, choose **Use file epoch** to start at its reference time. Both TLE lines need valid checksums. An OMM array uses the first record. Use Earth-centered TEME elements for SGP4 with UTC timestamps.

You can also enter classical elements or GCRF position and velocity. Distances are in meters, speeds in meters per second and input angles in degrees. History uses Beijing time. The simulation uses UTC and sets its own orbital epoch.

## Choose a propagator

- **Analytic two-body** uses only Earth's central gravity. Choose it to study basic orbital motion or an impulsive maneuver.
- **Numerical** uses DOPRI 5(4). Select J₂, drag, Sun and Moon gravity, or solar radiation pressure. Turn them all off to compare against the analytic solution.
- **SGP4** uses published orbital elements. Interventions such as maneuvers and docking cause a switch to numerical integration. Uncertainty increases away from the epoch.

In the local frame, Z points toward Earth, Y is along track and X is normal to the orbital plane. Predict a burn before executing it. These results are for learning and must never be used as flight commands.

## Power, supplies and faults

Power shows readings for the entire scene and the selected object. Generation and demand use kW. Stored energy uses kWh. Watch the battery and loads as sunlight fades in eclipse. Connections and bus settings affect the supply to individual modules.

Under **Supplies**, choose a source, destination, commodity and mass. Check the links under **Layout** if the transfer is blocked. Air exchange also requires both passage hatches to be open. Use **Devices** to schedule and repair faults. Alerts can pause the mission.

## Bring a simulated layout back to Build

Pause, open **Layout** and copy the current layout to Build. The new design keeps the vehicles, relative poses, connections and device settings. Orbit, inventories, parameter edits and mission progress belong to the checkpoint. Restore the checkpoint to continue flying.
