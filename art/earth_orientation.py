"""Extract IERS Bulletin A polar motion and UT1 records for offline playback."""
from pathlib import Path
from urllib.request import urlopen
import json

source = "https://maia.usno.navy.mil/ser7/finals2000A.all"
target = Path(__file__).resolve().parents[1] / 'web/src/orbit/iers.json'
target.parent.mkdir(exist_ok=True)
rows = []
with urlopen(source, timeout=90) as feed:
    for b in feed:
        text = b.decode("ascii")
        day = int(float(text[7:15]))
        if day < 51544 or not text[58:68].strip():
            continue
        rows.append([day,float(text[18:27]),float(text[37:46]),float(text[58:68]),
                     int(text[16]=='P' or text[57]=='P')])
target.write_text(json.dumps({'source':source,'rows':rows},separators=(',',':'))+'\n',encoding='ascii')
print('UT1 and polar motion, MJD UTC:', rows[0][0], rows[-1][0])
