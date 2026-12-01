"""Generate original teaching interiors in Blender. X is transverse, +Y is longitudinal, Z is up."""
from pathlib import Path
from math import pi
import bpy

DEST = Path(__file__).resolve().parents[1] / 'web/public/tiangong/interior'
DEST.mkdir(parents=True, exist_ok=True)

def make_room(name, length):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    palette = {
        'panel': (.78,.80,.78), 'edge': (.21,.28,.30), 'ivory': (.87,.83,.70),
        'rail': (.55,.36,.12), 'dark': (.035,.065,.08), 'blue': (.13,.36,.57),
        'liner': (.36,.48,.56), 'lamp': (.88,.95,1), 'signal': (.19,.65,.47),
    }
    mats = {}
    for key,color in palette.items():
        mat=bpy.data.materials.new(key)
        mat.diffuse_color=(*color,1)
        mat.use_nodes=True
        bs=mat.node_tree.nodes['Principled BSDF']
        bs.inputs['Base Color'].default_value=(*color,1)
        bs.inputs['Roughness'].default_value=.37 if key in ('rail','dark') else .72
        bs.inputs['Metallic'].default_value=.65 if key in ('rail','edge') else .08
        if key=='lamp':
            bs.inputs['Emission Color'].default_value=(*color,1)
            bs.inputs['Emission Strength'].default_value=.8
        mats[key]=mat
    def block(label,pos,size,mat,bevel=0):
        bpy.ops.mesh.primitive_cube_add(size=1,location=pos)
        o=bpy.context.object
        o.name=label
        for vertex in o.data.vertices:
            for axis in range(3): vertex.co[axis]*=size[axis]
        o.data.materials.append(mats[mat])
        if bevel:
            mod=o.modifiers.new('Soft edge','BEVEL');mod.width=bevel;mod.segments=2
            bpy.ops.object.modifier_apply(modifier=mod.name)
        return o
    width=1.66
    start=.65 if name=='Tianhe' else 0
    for height in (-1.43,1.43):
        block('Pressure liner',(0,(length+start)/2,height),(3.36,length-start,.06),'panel')
    bays=range(int(start),int(length)+1)
    for i in bays:
        lo=max(start,i);hi=min(length,i+1)
        if hi<=lo: continue
        s=(hi+lo)/2
        block('Ceiling strip',(0,s,1.38),(.44,(hi-lo)*.89,.035),'lamp',.012)
        block('Deck seam',(0,lo,-1.39),(3.26,.022,.019),'edge')
        for sign in (-1,1):
            block('Corner duct',(sign*1.5,s,1.27),(.29,hi-lo,.24),'ivory',.025)
            spans=[(lo,hi)]
            if name=='Tianhe':
                spans=[(lo,min(hi,13.51)),(max(lo,15.29),hi)]
            for a,b in spans:
                if b>a:
                    block('Wall panel',(sign*width,(a+b)/2,0),(.07,b-a,2.8),'panel')
    # Aft bulkhead. At the forward end the operating hatch is supplied by the viewer.
    end=start if name=='Tianhe' else length
    block('Closed bulkhead',(0,end,0),(3.32,.07,2.82),'ivory')
    def rack(sign,s,kind):
        x=sign*1.53
        block('Cabinet case',(x,s,0),(.22,1.34,2.12),'edge',.05)
        block('Instrument panel',(x-sign*.13,s,0),(.08,1.24,1.95),'ivory',.03)
        for dz in [-.70,-.38,-.06]:
            block('Drawer joint',(x-sign*.18,s,dz),(.02,1.16,.015),'dark')
            block('Latch',(x-sign*.20,s-.42,dz+.09),(.045,.14,.038),'rail',.012)
        if kind=='window':
            block('Observation window',(x-sign*.19,s,.46),(.04,.84,.58),'dark',.055)
            for side in [-1,1]:
                block('Experiment tray',(x-sign*.216,s+side*.2,.44),(.015,.30,.24),'signal',.02)
        else:
            block('Recessed display',(x-sign*.19,s-.18,.48),(.032,.60,.35),'dark',.035)
            for k in range(4):
                block('Indicator',(x-sign*.215,s+.21+k*.075,.48),(.018,.042,.042),'signal',.008)
        for side in [-1,1]:
            block('Hand rail',(sign*1.29,s+side*.56,.05),(.065,.065,1.45),'blue',.03)
    if name=='Tianhe':
        for s in [3.8,6.8,9.3]:rack(1,s,'console')
        for s in [3.5,6.0]:
            block('Crew berth surround',(-1.49,s,0),(.27,1.84,2.02),'edge',.09)
            block('Berth curtain',(-1.32,s,0),(.10,1.65,1.82),'liner',.06)
            for k in range(8):block('Curtain fold',(-1.25,s-.7+k*.2,0),(.05,.035,1.74),'blue',.015)
        rack(-1,9.6,'console')
        block('Galley worktop',(-1.15,9.6,-.19),(.50,1.22,.07),'panel',.03)
    else:
        for sign in [-1,1]:
            for i,s in enumerate([2.1,4.2,6.3,8.4]):
                rack(sign,s,'window' if name=='Wentian' and i%2==0 else 'console')
        if name=='Mengtian':
            for sign in [-1,1]:
                block('Cargo transfer guide',(sign*.57,10.6,-1.26),(.08,2.6,.13),'edge',.025)
        else:
            block('Work surface',(1.18,6.3,-.18),(.45,1.23,.065),'panel',.02)
    # Join by material to keep the number of draw calls independent of cabinet count.
    for key,mat in mats.items():
        batch=[o for o in bpy.context.scene.objects if o.type=='MESH' and o.data.materials[0]==mat]
        if not batch:continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in batch:o.select_set(True)
        bpy.context.view_layer.objects.active=batch[0]
        bpy.ops.object.join();bpy.context.object.name=name+'_'+key
    bpy.ops.export_scene.gltf(filepath=str(DEST/(name+'.glb')),export_format='GLB')

for module,length in [('Tianhe',16.6),('Wentian',10.2),('Mengtian',12.0)]:
    make_room(module,length)
