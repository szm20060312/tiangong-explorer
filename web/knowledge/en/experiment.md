# Orbit comparison

## One starting state, two models

Create a mission and open **Orbit comparison** under Overview or Orbit. The experiment takes a snapshot of the reference assembly and pauses the mission. Even if a free flyer is selected, the comparison uses the reference station.

Both paths start at the same UTC time with identical GCRF position and velocity. The baseline is an analytic two-body solution. Numerical integration adds your chosen perturbations. The comparison consumes no propellant and applies no burns. Resume the mission manually after closing the window.

## Run a controlled experiment

1. Select the standard T configuration, the built-in Tianhe OMM and its default epoch. Create a free flight mission and leave the clock at zero.
2. Open the experiment and select one orbital period. Select **Clear all**, then **Calculate**. Both methods now use the same central gravity model. Inspect their numerical agreement.
3. Enable J₂ only and recalculate. Keep the starting state and duration unchanged. Then repeat with only drag, only Sun and Moon gravity, or only radiation pressure.
4. Select a point on the curve or move the slider. Changing the quantity keeps the same samples. Export the experiment JSON to preserve inputs and results or the samples CSV for analysis.

## Interpret the graph

Each run includes 121 evenly spaced samples, including both endpoints. Position and velocity differences are magnitudes of vector differences. Signed components project numerical position minus analytic position onto the analytic orbit's local axes. Positive X is cross-track, Y is along-track and Z points toward Earth.

The chart adjusts its units to the data. The peak is the largest sampled magnitude. A continuous maximum could occur between samples. CSV uses meters, meters per second and seconds. T+ starts at the experiment epoch.

## What the four perturbations represent

- **J₂** accounts for the leading correction to central gravity associated with Earth's oblateness. It changes orbital orientation and along-track position.
- **Atmospheric drag** depends on the density model, velocity relative to the rotating atmosphere, projected area, mass and drag coefficient.
- **Sun and Moon gravity** uses the difference between their accelerations at the reference station and at Earth's center.
- **Solar radiation pressure** acts away from the Sun. It depends on solar distance, illuminated area and Sun visibility, which falls in eclipse.

Change one setting at a time. With several effects enabled the numerical path itself changes, so do not add individual endpoint distances.

## Limits of the comparison

Agreement between methods checks their consistency under the chosen assumptions. A difference between models does not establish either model's error relative to observations.

The mass, projected areas and drag coefficient remain fixed at their starting values. The atmosphere is simplified. Later attitude changes, dockings, resupply and maneuvers are excluded. The longest interval is six hours. An experiment file cannot restore a mission.
