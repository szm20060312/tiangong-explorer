"""Original concept models in metres. Exteriors use +Y forward; rooms use -Z forward."""
import bpy
import sys
from collections import defaultdict
from itertools import product
from math import cos, sin, tau, pi
from mathutils import Vector
from pathlib import Path
import json

base=Path(__file__).resolve().parents[1]/'web'
catalog=json.loads((base/'src/models.json').read_text(encoding='utf8'))
folder=base/'public/tiangong'
(folder/'extensions').mkdir(exist_ok=True)
V=Vector
X,Y,Z=V((1,0,0)),V((0,1,0)),V((0,0,1))
palette={'ceramic':(.80,.82,.83),'tiles':(.53,.60,.63),'metal':(.33,.41,.46),'foil':(.79,.48,.13),
         'rim':(.09,.13,.18),'black':(.013,.022,.04),'cells':(.015,.066,.34),'stripe':(.28,.43,.83),
         'light':(.65,.91,1.),'fabric':(.30,.45,.55),'accent':(.03,.36,.47),'lens':(.064,.24,.37),
         'orange':(.85,.24,.03),'lamp':(.79,.94,1.)}
def start(high):
    global hd,segments,batches,materials,part
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hd=high
    segments=96 if high else 24
    batches=defaultdict(lambda:([],[]))
    materials={}
    part='Hull'
    for key,color in palette.items():
        mat=bpy.data.materials.new(key)
        mat.diffuse_color=(*color,1)
        mat.use_nodes=True
        bs=mat.node_tree.nodes['Principled BSDF']
        bs.inputs['Base Color'].default_value=(*color,1)
        bs.inputs['Metallic'].default_value=.76 if key in ['metal','foil','rim','lens','cells'] else .09
        bs.inputs['Roughness'].default_value=.20 if key in ['cells','lens'] else .49
        if key in ['light','lamp']:
            bs.inputs['Emission Color'].default_value=(*color,1)
            bs.inputs['Emission Strength'].default_value=.64
        materials[key]=mat
def emit(mat,points,faces):
    verts,polys=batches[part,mat]
    offset=len(verts)
    verts.extend(points)
    polys.extend(tuple(offset+i for i in f) for f in faces)
def box(mat,center,size,basis=(X,Y,Z)):
    p=V(center)
    a,b,c=[axis*n*.5 for axis,n in zip(basis,size)]
    emit(mat,[p+x*a+y*b+z*c for z in (-1,1) for x,y in ((-1,-1),(1,-1),(1,1),(-1,1))],
         [(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)])
def rod(mat,a,b,r,R=None,n=0,caps=True):
    a,b=V(a),V(b)
    axis=(b-a).normalized()
    u=axis.orthogonal().normalized()
    v=axis.cross(u)
    n=n or segments
    R=r if R is None else R
    faces=[(k,(k+1)%n,n+(k+1)%n,n+k) for k in range(n)]
    if caps:faces.extend([tuple(reversed(range(n))),tuple(range(n,2*n))])
    emit(mat,[p+size*(cos(tau*k/n)*u+sin(tau*k/n)*v) for p,size in ((a,r),(b,R)) for k in range(n)],faces)
def drum(mat,y,d,r,R=None,caps=True):
    rod(mat,(0,y,0),(0,y+d,0),r,R,caps=caps)
def fittings(c):
    global part
    part='Fittings'
    for port in c['ports']:
        p=V(port['at']);n=V(port['axis'])
        rod('metal',p-n*.96,p-n*.12,.91,.83)
        rod('black',p-n*.122,p-n*.113,.68)
        u=V(port['up']);v=n.cross(u)
        for k in range(24 if hd else 8):
            t=tau*k/(24 if hd else 8)
            off=.86*(u*cos(t)+v*sin(t))
            rod('foil',p+off-n*.22,p+off-n*.145,.033,n=8)
    p=V(c['grapple'])
    rod('metal',p+Z*.52,p+Z*.07,.21,n=18)
    rod('foil',p+Z*.08,p,.24,n=18)
    rod('black',p,p-Z*.02,.125,n=16)
def wings(c):
    global part
    part='Wings'
    reach=c['span'];start=c['radius']+.48
    y=c['hinge'];w=c['chord']
    for sign in [-1,1]:
        mid=sign*(reach+start)/2
        rod('metal',(0,y,0),(sign*reach,y,0),.073,n=12)
        rod('foil',(sign*(start-.45),y,0),(sign*start,y,0),.19,n=16)
        for lane in [-1,1]:
            yy=y+lane*(w/4+.06)
            box('rim',(mid,yy,0),(reach-start,w*.49,.062))
            m=round((reach-start)/.55) if hd else 4
            for i in range(m):
                pitch=(reach-start)/m
                x=sign*(start+(i+.5)*pitch)
                box('cells',(x,yy,0),(pitch-.016,w*.48,.071))
                if hd:
                    for j in range(6):
                        box('stripe',(x,yy+(j-2.5)*w*.074,0),(pitch-.026,.006,.075))
            for edge in [-1,1]:
                box('foil',(mid,yy+edge*w*.245,0),(reach-start,.034,.077))
            if hd:
                for k in range(m+1):
                    x=sign*(start+k*(reach-start)/m)
                    rod('metal',(x,yy-w*.25,.05),(x,yy+w*.25,.05),.014,n=6)
def node_hull(c):
    # The six faces share one chamfered pressure vessel. Each collar stops
    # behind its docking plane, where the viewer installs a working socket.
    mid=Y*(c['length']/2)
    r=c['radius']-.065
    a=1.24
    def plate(points):
        normal=(points[1]-points[0]).cross(points[2]-points[0])
        if normal.dot(points[0])<0:points.reverse()
        emit('ceramic',[mid+v for v in points],[tuple(range(len(points)))])
    for u,v,w in [(X,Y,Z),(Y,Z,X),(Z,X,Y)]:
        for i,j in product((-1,1),repeat=2):
            b=i*u*r+j*v*a
            d=i*u*a+j*v*r
            plate([b-a*w,d-a*w,d+a*w,b+a*w])
            edge=(b+d)/2+.014*(i*u+j*v)+mid
            rod('metal',edge-a*w,edge+a*w,.036,n=10)
            for k in (-1,1):
                p=edge+w*(.82*k)
                rod('foil',p-.12*w,p+.12*w,.048,n=10)
    for i,j,k in product((-1,1),repeat=3):
        plate([V((i*r,j*a,k*a)),V((i*a,j*r,k*a)),V((i*a,j*a,k*r))])
    for p in c['ports']:
        n=V(p['axis']);u=V(p['up']);v=n.cross(u)
        center=mid+r*n
        plate([center-mid+a*(x*u+y*v) for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]])
        stripe='accent' if p['id'] not in ['dock','end'] else 'foil'
        rod('rim',center,center+n*.055,1.235)
        rod('tiles',center+n*.055,center+n*.34,1.15,.99)
        rod(stripe,center+n*.325,center+n*.412,1.02)
        rod('ceramic',center+n*.412,center+n*.624,1.01,.93)
        rod('metal',center+n*.615,center+n*.67,.96)
        # The two axial necks keep an adjacent node clear of the T's labs.
        neck=(V(p['at'])-center).length-.23
        if neck>.69:
            rod('ceramic',center+n*.66,center+n*neck,.945)
            rod('rim',center+n*(neck-.14),center+n*(neck-.078),.97)
            for j in range(12):
                t=tau*j/12
                off=.95*(u*cos(t)+v*sin(t))
                rod('metal',center+off+n*.66,center+off+n*(neck-.14),.024,n=8)
        for j in range(12):
            t=tau*j/12
            along=u*cos(t)+v*sin(t)
            b=center+1.165*along+n*.065
            rod('metal',b,center+along*1.017+n*.336,.032,n=8)
            if hd:
                rod('foil',b,b+n*.052,.047,n=8)
                rod('rim',center+along*1.005+n*.46,center+along*.932+n*.622,.019,n=8)
        for j in range(4):
            t=tau*(j+.5)/4
            along=u*cos(t)+v*sin(t)
            side=n.cross(along)
            b=center+1.44*along+n*.014
            box('metal',b,(.19,.36,.048),(along,side,n))
            box('light',b+n*.03,(.084,.23,.022),(along,side,n))
    fittings(c)

def node_room(c):
    global part
    part='Interior'
    # Match the viewer's four 2.88 x 1.78 m lateral bulkheads. Keep all
    # six passages open; the doors and hand wheels are instance-specific.
    half=c['roomLength']/2
    reach=next(p['at'][0] for p in c['ports'] if p['id']=='right')
    mid=-half*Z
    for n in (X,-X,Y,-Y):
        u=Z.cross(n)
        color='accent' if n.x else 'foil'
        for k in [-1,1]:
            depth=half-.89
            p=mid+Z*k*(.89+depth/2)
            box('ceramic',p+n*1.47,(.06,2.96,depth),(n,u,Z))
            for t in [-1,1]:
                if t==1:
                    edge=p+n*1.23+u*1.23
                    rod('accent',edge-Z*.98,edge+Z*.98,.032,n=12)
                    for offset in (-.87,.87):
                        rod('metal',edge+Z*offset,edge+Z*offset+(n+u)*.23,.047,n=12)
                box('tiles',p+n*1.406+u*(t*1.05),(.09,.22,depth),(n,u,Z))
                box('lamp',p+n*1.351+u*(t*1.05),(.03,.098,1.46),(n,u,Z))
            box('tiles',mid+Z*(k*.93)+n*((reach+1.44)/2),(reach-1.42,2.88,.08),(n,u,Z))
            box(color,mid+n*1.44+k*Z*.935,(.09,2.88,.09),(n,u,Z))
            center=mid+u*k*1.465+n*((reach+1.44)/2)
            box('ceramic',center,(reach-1.42,.05,1.8),(n,u,Z))
            box('lamp',center-u*k*.039,(1.02,.028,.082),(n,u,Z))
            if k==1:
                edge=mid+n*1.28+u*1.28
                rod('metal',edge-.93*Z,edge+.93*Z,.095,n=12)
                rod(color,edge-.57*Z,edge+.57*Z,.102,n=12)

def exterior(c):
    global part
    r=c['radius'];l=c['length'];shape=c['shape']
    if shape=='node':return node_hull(c)
    drum('metal',.12,.54,.83,1.07)
    drum('ceramic',.62,.58,1.07,r)
    if shape=='capsule':
        drum('ceramic',.65,2.75,1.03,r)
        drum('rim',3.4,.22,r)
        drum('metal',3.62,.34,r,r*.89)
        drum('tiles',3.96,l-4.1,r*.89)
        drum('rim',l-.14,.14,r*.9)
        for i in range(6):
            angle=tau*i/6
            n=V((cos(angle),0,sin(angle)))
            point=Y*2.33+n*1.77
            rod('rim',point-n*.18,point+n*.065,.29,n=32)
            rod('lens',point+n*.065,point+n*.08,.226,n=32)
        for j in range(12):
            a=tau*j/12
            p=V((1.55*cos(a),l-.14,1.55*sin(a)))
            rod('black',p,p+Y*.19,.14,.21,n=16)
        ys=[1.22,3.36,4.1,5.8,8.38]
    elif shape=='optics':
        drum('ceramic',1.2,3.89,r)
        drum('foil',5.09,.62,r,1.68)
        drum('black',5.71,l-5.71,1.66,caps=False)
        drum('lens',5.71,.08,1.00)
        drum('metal',l-.12,.12,1.71,caps=False)
        for i in range(11):drum('rim',5.85+i*.54,.046,1.674,caps=False)
        for i in range(4):
            a=tau*i/4+pi/4
            rod('metal',(1.66*cos(a),l-.62,1.66*sin(a)),(0,l-.98,0),.034,n=8)
        drum('foil',l-1.13,.25,.235)
        part='Aperture'
        rod('metal',(-1.8,l-.3,-.56),(-1.8,l-.3,.56),.12,n=18)
        rod('tiles',(-1.85,l-1.8,0),(-1.94,l-1.8,0),1.63)
        rod('rim',(-1.94,l-1.8,0),(-1.97,l-1.8,0),1.54)
        part='Hull'
        ys=[1.2,2.4,4.72]
    else:
        drum('ceramic',1.2,l-2.4,r)
        drum('tiles',l-1.2,.6,r,1.05)
        drum('metal',l-.6,.48,1.05,.83)
        ys=[1.2+i*(l-2.5)/6 for i in range(7)]
        if shape=='power':
            for j in range(8):
                a=tau*j/8
                n=V((cos(a),0,sin(a)))
                u=V((-sin(a),0,cos(a)))
                for v in (2.8,6.55):
                    box('rim',n*(r+.08)+Y*v,(.28,1.8,.83),(n,Y,u))
                    for k in range(9 if hd else 3):
                        box('metal',n*(r+.24)+Y*(v+(k-(4 if hd else 1))*.18),(.07,.044,.76),(n,Y,u))
        if shape=='store':
            for j in range(6):
                a=tau*j/6
                n=V((cos(a),0,sin(a)))
                rod('foil',n*(r+.12)+Y*5,n*(r+.12)+Y*7.4,.21,n=18)
    for y in ys:
        size=r if shape!='capsule' else (r*.90 if y>3.65 else 1.03+(y-.65)*.425)
        drum('metal',y,.055,size+.018)
        drum('accent',y+.058,.04,size+.015)
        if hd:
            for j in range(48):
                a=tau*j/48
                n=V((cos(a),0,sin(a)))
                rod('ceramic',n*size+Y*(y+.03),n*(size+.038)+Y*(y+.03),.016,n=6)
    for j in range(12):
        a=tau*j/12+pi/12
        n=V((cos(a),0,sin(a)));u=V((-sin(a),0,cos(a)))
        yStart=4.22 if shape=='capsule' else 1.34
        yStop=l-1.12 if shape!='optics' else 4.86
        radius=r*(.90 if shape=='capsule' else 1)
        rod('metal',n*(radius+.016)+Y*yStart,n*(radius+.016)+Y*yStop,.027,n=10)
        if hd:
            for v in range(int(yStop-yStart)):
                mid=n*(radius+.035)+Y*(yStart+.4+v)
                box('tiles',mid,(.044,.76,.49),(n,Y,u))
                for h in [-.19,.19]:
                    box('metal',mid+n*.025+u*h,(.03,.67,.024),(n,Y,u))
                box('foil',mid+n*.05+Y*.21,(.02,.078,.22),(n,Y,u))
    fittings(c);wings(c)

def interior(c):
    global part
    l=c['roomLength'];shape=c['shape']
    if shape=='node':return node_room(c)
    part='Interior'
    # Open end bulkheads are assembled by the viewer from the manifest.
    for k in [-1,1]:
        spans=[(.02,l-.02)] if shape!='hub' else [(.02,2.37),(4.23,l-.02)]
        for a,b in spans:
            box('ceramic',(k*1.47,0,-(a+b)/2),(.055,2.82,b-a))
            box('tiles',(0,k*1.39,-(a+b)/2),(3,.086,b-a))
        for i in range(int(l)):
            if shape=='hub' and i in (2,3,4):continue
            z=-i-.48
            box('lamp',(k*.53,1.32,z),(.22,.044,.79))
            box('rim',(k*.55,-1.34,z),(.045,.035,.85))
            for v in [-1,1]:
                rod('accent',(k*1.15,v*1.16,z-.33),(k*1.15,v*1.16,z+.33),.028,n=12)
        if shape=='hub':
            for j in [-1,1]:
                box('metal',(k*1.73,j*1.28,-3.3),(.58,.12,1.86))
                box('metal',(k*1.28,j*1.73,-3.3),(.12,.58,1.86))
            for y in [2.36,4.24]:
                box('ceramic',(k*1.98,0,-y),(1.2,2.8,.085))
                box('ceramic',(0,k*1.98,-y),(2.8,1.2,.085))
        for j in range(1,int(l)-1):
            if shape in ['hub','capsule'] and j<=4:continue
            z=-j-.5
            box('metal',(k*1.355,0,z),(.20,2.14,.94))
            if shape=='power':
                for h in range(6):
                    p=(k*1.215,-.8+h*.33,z)
                    box('rim',p,(.092,.30,.90))
                    box('light',(k*1.158,p[1],z+.24),(.04,.044,.14))
                    for i in range(8):
                        box('tiles',(k*1.16,p[1],z-.37+i*.058),(.022,.18,.014))
            else:
                for y in [-.7,0,.7]:
                    box('fabric' if shape=='store' else 'ceramic',(k*1.21,y,z),(.155,.63,.83))
                    for dz in [-.28,.28]:
                        box('accent',(k*1.127,y,z+dz),(.031,.59,.055))
                    box('light',(k*1.123,y+.09,z),(.018,.095,.23))
    if shape=='capsule':
        box('ceramic',(0,0,-l),(3,2.9,.09))
        for j in [-1,0,1]:
            x=j*.73
            box('metal',(x,-.18,-3.51),(.69,1.67,.26))
            box('fabric',(x,-.05,-3.34),(.58,1.25,.16))
            box('rim',(x,.62,-3.27),(.49,.35,.18))
            box('fabric',(x,-.78,-3.03),(.61,.16,.84))
            for sign in [-1,1]:
                box('orange',(x+sign*.15,.0,-3.235),(.044,1.15,.045))
        for k in [-1,1]:
            rod('rim',(k*1.38,.22,-1.76),(k*1.29,.22,-1.76),.36,n=48)
            rod('lens',(k*1.29,.22,-1.76),(k*1.27,.22,-1.76),.30,n=48)
        box('metal',(0,.88,-.95),(1.19,.57,.13))
        for i in [-1,1]:box('lens',(.29*i,.88,-1.03),(.50,.38,.055))

def export(path):
    groups={}
    for (section,mat),(points,faces) in batches.items():
        if section not in groups:
            group=bpy.data.objects.new(section,None);groups[section]=group
            bpy.context.collection.objects.link(group)
        objmesh=bpy.data.meshes.new(section+'_'+mat)
        objmesh.from_pydata(points,[],faces)
        objmesh.materials.append(materials[mat])
        objmesh.update()
        obj=bpy.data.objects.new(objmesh.name,objmesh)
        bpy.context.collection.objects.link(obj)
        obj.parent=groups[section]
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_yup=False,export_texcoords=False)
targets=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else catalog.keys()
for name in targets:
    c=catalog[name]
    for detail in (False,True):
        start(detail);exterior(c)
        export(folder/'extensions'/(name+('.glb' if detail else '-lite.glb')))
    if c['roomLength']:
        start(True);interior(c)
        export(folder/'interior'/(name+'.glb'))
