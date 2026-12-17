Tiangong Explorer · Orbital environment

The overview.webp backdrop was rendered offline using web/scripts/render-overview.mjs. It combines the Earth maps and HYG stars below with illustrative stars, procedural clouds and atmospheric scattering. The view does not report the station's current orientation or location. Credit Tiangong Explorer contributors, Solar System Scope and David Nash / Astronexus. The derived backdrop is licensed under CC BY-SA 4.0.

Earth maps
Day, night and cloud maps at 2K, and day and night maps at 8K.
Solar System Scope · https://www.solarsystemscope.com/textures/
CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/
Lighting, reflections, cloud offsets and atmosphere are composited in the browser. The base maps do not represent current weather.

Star catalog
David Nash / Astronexus HYG Database v4.1
https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT
The derived hyg.json contains 6,681 stars of apparent magnitude 6.25 or brighter, excluding the Sun. Fields include right ascension, declination, apparent magnitude and color index. Missing color indices use 0.5.
CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/ · HYG-LICENSE.txt

Earth orientation and propagation
IERS Bulletin A · USNO finals2000A.all
https://maia.usno.navy.mil/products/daily.htm
Polar motion and UT1−UTC are taken from MJD 51544 through 61756. Predictions are marked and values outside this range are approximated.
Earth orientation and Sun and Moon ephemerides use @tsastro/tsofa 18.1.0. See TSOFA-LICENSE.txt for the library and IAU SOFA notices.
General perturbations data are propagated with satellite.js 7.2.0. See SATELLITE-LICENSE.txt.
The source data scripts are art/environment.py and art/earth_orientation.py.
