"""Fetch licensed Solar System Scope maps and derive a magnitude-limited HYG catalog."""
import csv
from io import TextIOWrapper
import json
from pathlib import Path
from urllib.request import urlopen, Request

dest = Path(__file__).resolve().parents[1] / 'web/public/orbit'
dest.mkdir(parents=True, exist_ok=True)
maps = 'https://www.solarsystemscope.com/textures/download/'
hyg = 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv'

def request(url):
    return urlopen(Request(url, headers={'User-Agent':'TiangongExplorerAssetBuilder/3.0'}),timeout=120)

def textures():
    for name in ['2k_earth_daymap','2k_earth_nightmap','2k_earth_clouds','8k_earth_daymap','8k_earth_nightmap']:
        file=dest/(name+'.jpg')
        with request(maps+file.name) as response:
            data=response.read()
            if not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9'):
                raise ValueError('Incomplete texture '+file.name)
            file.write_bytes(data)
            print(name,len(data),flush=True)

def stars():
    with request(hyg) as response:
        rows=csv.DictReader(TextIOWrapper(response, encoding='utf-8-sig'))
        points=[]
        for row in rows:
            if int(row['id']) and float(row['mag'])<=6.25:
                points.extend([float(row[k]) for k in ('ra','dec','mag')]+[float(row['ci'] or .5)])
    (dest/'hyg.json').write_text(json.dumps(points,separators=(',',':')),encoding='utf8')
    print('HYG stars',len(points)//4)

if __name__=='__main__':
    import sys
    if 'stars' not in sys.argv:textures()
    if 'maps' not in sys.argv:stars()
