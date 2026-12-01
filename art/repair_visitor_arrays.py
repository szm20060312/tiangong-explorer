"""Rebuild the visitor wing skins from the original learning kit (Python, numpy, Pillow).

The reduced meshes retain the panel perimeter and spars, but some isolated
rectangles have only one triangle or disappear completely on the cell side.
The two measured skin planes are in each craft's local coordinates, in metres.
"""
from io import BytesIO
from pathlib import Path
import json
import struct
import zipfile

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / '免费学习素材/tiangong-learning-models.zip'
DEST = ROOT / 'web/public/tiangong/visitors'
SKINS = {
    # thickness axis, back plane, cell plane, number of panel sections per wing
    'shenzhou-forward': (2, -.03023, -.03873, 4),
    'shenzhou-nadir': (1, .07099, .07909, 4),
    'tianzhou': (2, .01571, .00628, 3),
}


def cell_texture(rows):
    # Self-authored schematic grid, with an edge margin and a central busbar.
    w, h = 256, rows * 32
    image = Image.new('RGB', (w, h), '#9ca9a5')
    draw = ImageDraw.Draw(image)
    tones = ['#304c82', '#35568b', '#314e7b', '#3a5987']
    for row in range(rows):
        for col in range(8):
            x, y = col * 32, row * 32
            draw.rounded_rectangle((x+1,y+1,x+30,y+30), radius=2, fill=tones[(3*row+col)%4])
            draw.line((x+16,y+2,x+16,y+29), fill='#687ea0')
    draw.line((128,0,128,h), fill='#b3a582', width=2)
    out = BytesIO()
    image.save(out, format='PNG')
    return out.getvalue()


def read_accessor(doc, binary, index):
    a = doc['accessors'][index]
    v = doc['bufferViews'][a['bufferView']]
    dtype = np.dtype({5122:'<i2', 5123:'<u2', 5125:'<u4'}[a['componentType']])
    size = {'VEC3':3, 'SCALAR':1}[a['type']]
    array = np.ndarray((a['count'], size), dtype, buffer=binary,
                       offset=v.get('byteOffset',0)+a.get('byteOffset',0),
                       strides=(v.get('byteStride',dtype.itemsize*size), dtype.itemsize))
    return np.maximum(-1,array.astype(float)/np.iinfo(dtype).max) if a.get('normalized') else array.copy()


def repair(data, name):
    length = struct.unpack_from('<I', data, 12)[0]
    d = json.loads(data[20:20+length])
    binary = bytearray(data[28+length:28+length+d['buffers'][0]['byteLength']])
    node = d['nodes'][0]
    prim, = d['meshes'][node['mesh']]['primitives']
    positions = read_accessor(d,binary,prim['attributes']['POSITION']) * node['scale'] + node['translation']
    faces = read_accessor(d,binary,prim['indices']).reshape(-1,3)
    triangles = positions[faces]
    axis, back, front, count = SKINS[name]
    along = 3-axis
    skin_plane = lambda z: np.max(np.abs(triangles[:,:,axis]-z),axis=1)<.0006
    outer = (triangles[:,:,0].min(axis=1)>1.8) | (triangles[:,:,0].max(axis=1)<-1.8)
    sheets = outer & skin_plane(back) & (np.ptp(triangles[:,:,along],axis=1)>1)
    intervals = []
    for lo,hi in sorted((tri[:,0].min(),tri[:,0].max()) for tri in triangles[sheets]):
        if intervals and lo<=intervals[-1][1]+.002:
            intervals[-1][1]=max(intervals[-1][1],hi)
        else:
            intervals.append([lo,hi])
    if len(intervals)!=count*2:
        raise ValueError(f'{name}: unexpected panel outlines {intervals}')
    lateral = triangles[:,:,0]
    old_faces = np.zeros(len(faces),dtype=bool)
    rectangles = []
    for lo,hi in intervals:
        span = (lateral.min(axis=1)>=lo-.001) & (lateral.max(axis=1)<=hi+.001)
        panel = triangles[sheets & span]
        low, high = panel[:,:,along].min(),panel[:,:,along].max()
        footprint = span & (triangles[:,:,along].min(axis=1)>=low-.001) & (triangles[:,:,along].max(axis=1)<=high+.001)
        old_faces |= footprint & (skin_plane(front)|skin_plane(back))
        rectangles.append((lo,hi,low,high))

    def view(payload,target=None):
        binary.extend(bytes(-len(binary)%4))
        info={'buffer':0,'byteOffset':len(binary),'byteLength':len(payload)}
        if target: info['target']=target
        binary.extend(payload)
        d['bufferViews'].append(info)
        return len(d['bufferViews'])-1

    # Keep the hull's original, quantized vertex streams (including docking faces).
    filtered = faces[~old_faces].flatten()
    acc = d['accessors'][prim['indices']]
    old_view = d['bufferViews'][acc['bufferView']]
    offset = old_view.get('byteOffset',0)+acc.get('byteOffset',0)
    binary[offset:offset+filtered.nbytes]=filtered.tobytes()
    acc.update(count=len(filtered),min=[int(filtered.min())],max=[int(filtered.max())])

    image_view=view(cell_texture(16 if count==3 else 8))
    d['images'].append({'name':'Solar cells','mimeType':'image/png','bufferView':image_view})
    d['samplers'].append({'minFilter':9987,'magFilter':9729,'wrapS':33071,'wrapT':33071})
    d['textures'].append({'source':len(d['images'])-1,'sampler':len(d['samplers'])-1})
    cell_material=len(d['materials'])
    d['materials'].extend([
        {'name':'Cell face','pbrMetallicRoughness':{'baseColorTexture':{'index':len(d['textures'])-1},
          'roughnessFactor':.49,'metallicFactor':.28}},
        {'name':'Insulated backing','pbrMetallicRoughness':{'baseColorFactor':[.58,.32,.13,1],
          'roughnessFactor':.69,'metallicFactor':.22}},
    ])
    sign=np.sign(front-back)
    def quad(points,normal,uv=None):
        order=[0,1,2,0,2,3]
        if np.dot(np.cross(points[1]-points[0],points[2]-points[0]),normal)<0:
            order=[0,2,1,0,3,2]
        return [(points[i],normal,uv[i] if uv else None) for i in order]
    cells,backing=[],[]
    for left,right,low,high in rectangles:
        rect=np.zeros((4,3))
        rect[:,0]=[left,right,right,left]
        rect[:,along]=[low,low,high,high]
        top,base=rect.copy(),rect.copy()
        top[:,axis],base[:,axis]=front,back
        normal=np.eye(3)[axis]*sign
        cells.extend(quad(top,normal,[(0,0),(1,0),(1,1),(0,1)]))
        backing.extend(quad(base,-normal))
        for i in range(4):
            j=(i+1)%4
            edge_normal=(rect[i]+rect[j])/2-rect.mean(axis=0)
            edge_normal/=np.linalg.norm(edge_normal)
            backing.extend(quad(np.array([base[i],base[j],top[j],top[i]]),edge_normal))

    def floats(values,kind):
        array=np.asarray(values,dtype='<f4')
        desc={'bufferView':view(array.tobytes(),34962),'componentType':5126,
              'type':kind,'count':len(array)}
        if kind=='VEC3':
            desc.update(min=array.min(axis=0).tolist(),max=array.max(axis=0).tolist())
        d['accessors'].append(desc)
        return len(d['accessors'])-1
    primitives=[]
    for surface,mat in [(cells,cell_material),(backing,cell_material+1)]:
        pp,nn,uu=zip(*surface)
        attributes={'POSITION':floats(pp,'VEC3'),'NORMAL':floats(nn,'VEC3')}
        if mat==cell_material: attributes['TEXCOORD_0']=floats(uu,'VEC2')
        primitives.append({'attributes':attributes,'material':mat,'mode':4})
    d['meshes'].append({'name':'Panel skins','primitives':primitives})
    d['nodes'].append({'name':'Solar panel skins','mesh':len(d['meshes'])-1})
    d['scenes'][0]['nodes'].append(len(d['nodes'])-1)
    d['asset']['extras']['changes']+='; visitor panel faces reconstructed from their existing section outlines, with a new schematic cell grid and insulated reverse.'
    d['buffers'][0]['byteLength']=len(binary)
    meta=json.dumps(d,separators=(',',':'),ensure_ascii=False).encode('utf8')
    meta+=b' '*(-len(meta)%4)
    binary.extend(bytes(-len(binary)%4))
    return (struct.pack('<4sII',b'glTF',2,28+len(meta)+len(binary))+struct.pack('<I4s',len(meta),b'JSON')+
            meta+struct.pack('<I4s',len(binary),b'BIN\0')+binary)


if __name__=='__main__':
    with zipfile.ZipFile(KIT) as kit:
        for name in SKINS:
            filename='tiangong-'+name+'.glb'
            (DEST/filename).write_bytes(repair(kit.read('parts/'+filename),name))
