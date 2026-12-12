"""Generate original teaching interiors in Blender. X is transverse, +Y is longitudinal, Z is up."""
from pathlib import Path
from math import pi, sin, cos, tau
import json
import sys
import bpy
sys.path.insert(0, str(Path(__file__).resolve().parent))
from interior_details import furnish

DEST = Path(__file__).resolve().parents[1] / 'web/public/tiangong/interior'
DEST.mkdir(parents=True, exist_ok=True)
poses = json.loads((DEST.parent / 'presets.json').read_text(encoding='utf-8'))
side_ports = {sign: poses['tee'][lab]['translation']
              for sign, lab in [(-1, 'Wentian'), (1, 'Mengtian')]}

def make_room(name, length):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    palette = {
        'panel': (.78,.80,.78), 'edge': (.21,.28,.30), 'ivory': (.87,.83,.70),
        'rail': (.55,.36,.12), 'dark': (.035,.065,.08), 'blue': (.13,.36,.57),
        'liner': (.31,.43,.52), 'lamp': (.88,.95,1), 'signal': (.13,.62,.42),
        'silver': (.5,.58,.64), 'rust': (.69,.05,.025), 'amber': (.95,.36,.047),
        'display': (.008,.032,.064), 'cyan': (.10,.67,.89), 'cloth': (.24,.34,.44),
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
        if key=='silver':bs.inputs['Metallic'].default_value=.52
        if key=='cloth':
            bs.inputs['Roughness'].default_value=.97
            bs.inputs['Sheen Weight'].default_value=.38
            # Original repeating weave, embedded as a small lossless PNG.
            image=bpy.data.images.new('Berth weave',width=64,height=64,alpha=False)
            pixels=[]
            for y in range(64):
                for x in range(64):
                    warp=(x//3+y//3)%2
                    relief=.78+.18*sin((x if warp else y)*pi/2)+.04*cos((x+y)*pi/4)
                    pixels.extend([.55*relief,.65*relief,.74*relief,1])
            image.pixels[:]=pixels
            image.file_format='PNG'
            image.pack()
            tex=mat.node_tree.nodes.new('ShaderNodeTexImage')
            tex.image=image
            mat.node_tree.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
        if key in ('lamp','signal','cyan','amber'):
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
    def tube(label,a,b,r,mat,sides=16):
        from mathutils import Vector
        start_v,end_v=Vector(a),Vector(b)
        direction=end_v-start_v
        bpy.ops.mesh.primitive_cylinder_add(vertices=sides,radius=r,depth=direction.length,location=(start_v+end_v)/2)
        o=bpy.context.object;o.name=label
        o.rotation_euler=direction.to_track_quat('Z','Y').to_euler()
        o.data.materials.append(mats[mat])
    def hoop(label,pos,r,thick,mat,along_wall=False):
        bpy.ops.mesh.primitive_torus_add(major_segments=48,minor_segments=8,major_radius=r,minor_radius=thick,location=pos,
            rotation=(0,pi/2,0) if along_wall else (pi/2,0,0))
        obj=bpy.context.object;obj.name=label;obj.data.materials.append(mats[mat])
    def placard(sign,s,h,text):
        x=sign*1.265
        block('Equipment placard',(x,s,h),(.018,1.06,.16),'dark',.008)
        bpy.ops.object.text_add(location=(x-sign*.014,s+sign*.47,h-.045))
        o=bpy.context.object;o.data.body=text;o.data.size=.092;o.data.extrude=.0004
        o.rotation_euler=(pi/2,0,-sign*pi/2)
        o.data.materials.append(mats['panel']);bpy.ops.object.convert(target='MESH')
    start=.65 if name=='Tianhe' else 0
    sides = {s: side_ports[s][0] if name=='Tianhe' else s*1.66 for s in [-1,1]}
    for height in (-1.43,1.43):
        block('Pressure liner',((sides[-1]+sides[1])/2,(length+start)/2,height),
              (sides[1]-sides[-1]+.04,length-start,.06),'panel')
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
                dock_y = side_ports[sign][1]
                spans=[(lo,min(hi,dock_y-.89)),(max(lo,dock_y+.89),hi)]
            for a,b in spans:
                if b>a:
                    block('Wall panel',(sides[sign],(a+b)/2,0),(.07,b-a,2.8),'panel')
            angled=block('Lower equipment chase',(sign*1.52,s,-1.25),(.32,hi-lo,.14),'liner',.018)
            angled.rotation_euler.y=-sign*pi/4
            if i%2==0:
                for offset in [-.16,.16]:
                    tube('Vent groove',(sign*1.38,s+offset,1.18),(sign*1.38,s+offset+.10,1.18),.018,'edge')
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
        # One open berth and one screened berth. The layered fabric, round
        # window and galley bags reference the National Museum exhibit.
        block('Open berth back',(-1.59,3.5,0),(.09,1.93,1.80),'ivory',.043)
        for side in [-1,1]:
            block('Berth liner',(-1.42,3.5+side*.96,0),(.39,.082,1.92),'ivory',.038)
            block('Berth edging',(-1.40,3.5,side*.93),(.45,1.96,.083),'silver',.032)
        block('Sleep pad',(-1.35,3.5,-.77),(.417,1.77,.19),'panel',.076)
        block('Blue sleeping bag',(-1.338,3.55,-.665),(.42,1.57,.15),'blue',.07)
        for k in range(10):
            block('Quilted baffle',(-1.32,3.01+.143*k,-.60),(.357,.147,.076),'blue',.035)
        block('Fabric head rest',(-1.33,2.89,-.57),(.366,.4,.13),'liner',.059)
        for k in [-1,1]:
            block('Sleep restraint',(-1.32,3.58+.41*k,-.552),(.36,.054,.018),'ivory',.007)
        hoop('Berth window',(-1.503,3.72,.12),.203,.029,'silver',True)
        tube('Berth window glass',(-1.54,3.72,.12),(-1.506,3.72,.12),.19,'display',48)
        tube('Grab loop',(-1.42,3.0,.19),(-1.42,3.0,.41),.015,'edge')
        for height in [.19,.41]:tube('Grab end',(-1.42,3.0,height),(-1.55,3.0,height),.015,'edge')
        for s in [6.0]:
            block('Crew berth surround',(-1.49,s,0),(.27,1.84,2.02),'edge',.09)
            block('Berth curtain',(-1.32,s,0),(.10,1.65,1.82),'liner',.06)
            for k in range(8):block('Curtain fold',(-1.25,s-.7+k*.2,0),(.05,.035,1.74),'blue',.015)
        rack(-1,9.6,'console')
        block('Galley worktop',(-1.15,9.6,-.19),(.50,1.22,.07),'panel',.03)
        placard(-1,9.6,.85,'GALLEY / 01')
        block('Food warmer hatch',(-1.26,9.62,.35),(.12,.61,.43),'edge',.05)
        block('Food warmer glass',(-1.18,9.62,.35),(.04,.46,.28),'dark',.04)
        block('Provision bay',(-1.53,10.61,0),(.14,.64,1.83),'edge',.026)
        for y,z,w,h in [(10.61,.595,.55,.34),(10.455,.011,.24,.758),(10.61,-.605,.552,.35)]:
            block('Soft stowage case',(-1.352,y,z),(.24,w,h),'panel',.047)
            block('Canvas handle',(-1.216,y,z),(.04,.047,h*.49),'blue',.015)
            block('Inventory tab',(-1.222,y-w*.21,z+h*.30),(.016,.094,.044),'signal',.006)
        block('Water unit',(-1.35,10.738,.012),(.234,.26,.72),'ivory',.024)
        block('Water level window',(-1.224,10.72,.028),(.026,.104,.51),'dark',.012)
        for k in range(9):
            block('Water level tick',(-1.207,10.749,-.16+k*.046),(.009,.036,.007),'panel')
        # Functional vignettes, positioned for circulation in the teaching model.
        rack(1,1.75,'console');placard(1,1.75,.85,'MED / CARE')
        for k in range(3):
            block('Medical stowage pouch',(1.22,1.42+k*.32,-.36),(.12,.28,.34),'liner',.045)
            block('Pouch strap',(1.15,1.42+k*.32,-.36),(.025,.045,.32),'blue')
        placard(1,3.8,.85,'CREW / WORK')
        block('Keyboard tray',(1.17,3.8,.02),(.32,.66,.04),'edge',.02)
        for k in range(10):
            block('Keyboard keys',(1.08,3.55+.054*k,.054),(.10,.035,.015),'ivory')
        block('Hygiene compartment surround',(-1.50,1.55,0),(.24,1.42,2.14),'edge',.07)
        block('Privacy partition',(-1.35,1.55,0),(.09,1.32,2.04),'panel',.06)
        placard(-1,1.55,.62,'HYGIENE')
        rack(-1,7.85,'console');placard(-1,7.85,.85,'EXERCISE')
        hoop('Ergometer crank housing',(-1.2,7.85,-.20),.23,.056,'edge',True)
        for j in [-1,1]:
            tube('Opposed crank',(-1.16,7.85,-.20),(-1.15,7.85+j*.21,-.20+j*.12),.038,'rail')
            block('Pedal restraint',(-1.07,7.85+j*.21,-.20+j*.12),(.19,.13,.06),'dark',.02)
    else:
        for sign in [-1,1]:
            for i,s in enumerate([2.1,4.2,6.3,8.4]):
                rack(sign,s,'window' if name=='Wentian' and i%2==0 else 'console')
        if name=='Mengtian':
            for sign in [-1,1]:
                block('Cargo transfer guide',(sign*.57,10.6,-1.26),(.08,2.6,.13),'edge',.025)
        else:
            block('Work surface',(1.18,6.3,-.18),(.45,1.23,.065),'panel',.02)
        if name=='Wentian':
            for sign,s,label in [(-1,2.1,'LIFE / ECOLOGY'),(1,4.2,'GLOVEBOX'),(-1,6.3,'BIOLOGY'),(1,8.4,'VARIABLE G')]:
                placard(sign,s,.85,label)
            for ds in [-.23,.23]:
                hoop('Glove port',(1.28,4.2+ds,.31),.137,.025,'edge',True)
                tube('Glove sleeve',(1.30,4.2+ds,.31),(1.19,4.2+ds,.24),.107,'liner')
            for k in range(3):
                block('Sample cassette',(-1.276,1.82+k*.27,.40),(.046,.21,.23),'signal',.012)
            for k in range(3):
                s=9.5+k*1.0
                block('Berth curtain surround',(-1.54,s,0),(.17,.91,1.94),'edge',.04)
                block('Berth curtain',(-1.43,s,0),(.08,.80,1.82),'liner',.045)
                hoop('Berth porthole surround',(-1.36,s,.43),.17,.025,'panel',True)
                tube('Berth porthole',(-1.41,s,.43),(-1.37,s,.43),.15,'dark',32)
            placard(1,10.4,.83,'CREW / HYGIENE')
            block('Hygiene compartment',(1.56,10.4,0),(.14,1.45,1.98),'ivory',.075)
            hoop('Airlock transition',(0,12.35,0),1.19,.09,'edge')
            hoop('Pressure hatch surround',(0,length-.11,0),.87,.1,'ivory')
            for j in [-1,1]:
                tube('Airlock handhold',(j*.83,length-.30,-.54),(j*.83,length-.30,.54),.042,'blue')
        else:
            for sign,s,label in [(-1,2.1,'FLUID PHYSICS'),(1,4.2,'COMBUSTION'),(-1,6.3,'MATERIALS'),(1,8.4,'PRECISION / TIME')]:
                placard(sign,s,.85,label)
            hoop('Chamber viewing port',(1.27,4.2,.34),.24,.04,'edge',True)
            for k in range(4):
                tube('Experiment cassette',(-1.27,6.0+.18*k,.22),(-1.27,6.0+.18*k,.61),.045,'rail')
            for s in [11.0,12.4]:
                block('Payload carrier',(0,s,-1.11),(1.40,.92,.14),'edge',.035)
                for j in [-1,1]:block('Restraint lug',(j*.51,s,-1.0),(.12,.62,.12),'rail',.02)
            hoop('Cargo lock observation threshold',(0,11.65,0),1.24,.085,'edge')
            hoop('Cargo outer hatch',(0,length-.12,0),1.02,.09,'ivory')
            for i in range(12):
                a=tau*i/12
                tube('Hatch fixture',(.98*cos(a),length-.18,.98*sin(a)),(.98*cos(a),length-.23,.98*sin(a)),.036,'edge',8)
    furnish(name,start,length,mats)
    # Preserve pivots for moving devices rather than baking them into wall meshes.
    from mathutils import Vector
    moving={
        'Sleep restraint':'belt','Berth curtain':'curtain','Curtain fold':'curtain',
        'Soft stowage case':'locker','Canvas handle':'locker','Inventory tab':'locker',
        'Opposed crank':'pedal','Pedal restraint':'pedal','Payload carrier':'platform',
        'Restraint lug':'platform','Glove sleeve':'glove','Sample cassette':'sample',
        'Experiment tray':'sample','Experiment cassette':'materials'
    }
    pivots={'pedal':(-1.16,7.85,-.2),'curtain':(-1.25,5.16,0),
            'curtain9':(-1.4,9.08,0),'curtain10':(-1.4,10.08,0),'curtain11':(-1.4,11.08,0)}
    parents={}
    for obj in list(bpy.context.scene.objects):
        if obj.type!='MESH':continue
        action=obj.get('actuator',moving.get(obj.name.split('.')[0]))
        if action=='curtain' and name=='Wentian':action+=str(int(obj.location.y))
        if not action:continue
        if action not in parents:
            pivot=bpy.data.objects.new('Control_'+action,None)
            pivot['device']=action
            pivot.location=Vector(pivots.get(action,(0,0,0)))
            bpy.context.collection.objects.link(pivot)
            parents[action]=pivot
        obj.parent=parents[action]
        obj.location-=obj.parent.location
    # Join by material to keep the number of draw calls independent of cabinet count.
    for key,mat in mats.items():
        batch=[o for o in bpy.context.scene.objects if o.type=='MESH' and not o.parent and o.data.materials[0]==mat]
        if not batch:continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in batch:o.select_set(True)
        bpy.context.view_layer.objects.active=batch[0]
        if len(batch)>1:bpy.ops.object.join()
        bpy.context.object.name=name+'_'+key
    bpy.ops.export_scene.gltf(filepath=str(DEST/(name+'.glb')),export_format='GLB',export_image_format='AUTO',export_extras=True)

lengths = {'Tianhe': poses['inline']['Wentian']['translation'][1], 'Wentian': 13.6, 'Mengtian': 14.2}
modules = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else list(lengths)
for module in modules:
    make_room(module,lengths[module])
