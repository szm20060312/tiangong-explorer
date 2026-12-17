# Data and sources

## Read parameter grades

Open **Layout** in Simulate, choose **Parameters** and search by name, unit or field. Expand **Sources and scope**. A grade describes provenance. Accuracy also depends on assumptions and inputs.

- **A · Published** values come from public dimensions or reference examples. Average human metabolism is not a measurement of an individual astronaut.
- **B · Derived** values use calculations such as taking half the maximum diameter for an equivalent radius.
- **C · Estimated** values fill gaps in the public record, including equivalent dry mass, efficiency and cabin loads.
- **D · User edit** means a value was entered for the active copy. Check units and limits before applying it.

The ±20% sensitivity estimates compare nearby values. They are not a statistical confidence interval. Export parameter JSON under Log to review the settings.

## Why dimensions and masses differ between views

Explore and Build estimate structural mass from dry mass plus starting propellant. A running mission also accounts for supplies, consumption, separation and transfers. Compare like quantities by checking whether a reading covers the scene, an assembly or a single vehicle.

Published hull length, overall bounds with arrays and the target-plane ruler measure different things. To compare distances on the model, use the same endpoints, layout and deployment state.

## Altitude and ground tracks

The ground point and geodetic altitude use the WGS 84 ellipsoid. Perigee and apogee heights use orbital radii minus Earth's equatorial radius. The reference surfaces differ, so subtracting these readings does not measure instrument error.

Orbit view starts with an example orbit. In Simulate, the ground track uses a two-body approximation from the reference station's current state and excludes future maneuvers. Clouds, cabin features and some mechanisms are illustrative. Results are for research exercises and education only.

## Epoch, elements and reference frames

- **Epoch** is the reference time of an orbital state. Propagation estimates that state at another time. T+ measures simulated time from the start.
- **TLE** stores orbit data in two fixed-format lines. **OMM** stands for Orbit Mean-Elements Message. The app accepts JSON with those fields. Both inputs support SGP4.
- **TEME** is the frame of the SGP4 results used here. **GCRF** is the geocentric frame used internally for position and velocity. Align times, units and reference frames before comparing components.
- **Semi-major axis** describes the size of the orbital ellipse. **Eccentricity** measures how far its shape departs from circular. **Inclination** describes its tilt relative to the equator. The two-body period is derived from the initial position, velocity and Earth's gravitational parameter.
