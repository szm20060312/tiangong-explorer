"""Build the educational near-view hatch. Run with Blender --background --python art/build_hatch.py."""
from pathlib import Path
from math import cos, sin, tau, pi
import bpy

OUTPUT = Path(__file__).resolve().parents[1] / "web/public/tiangong/detail"
OUTPUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    for key, value in [("Base Color", (*color, 1)), ("Metallic", metallic), ("Roughness", roughness)]:
        shader.inputs[key].default_value = value
    return mat

alloy = material("Machined alloy", (.52, .58, .61), .72, .33)
paint = material("Ivory enamel", (.76, .79, .78), .22, .42)
rubber = material("Dark seal", (.023, .031, .036), .04, .86)
handle = material("Amber handholds", (.82, .38, .045), .45, .36)

def finish(name, mat):
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    return obj

def ring(name, r, section, z, mat):
    bpy.ops.mesh.primitive_torus_add(major_segments=72, minor_segments=12,
        major_radius=r, minor_radius=section, location=(0, 0, z))
    obj = finish(name, mat)
    for f in obj.data.polygons:
        f.use_smooth = True
    return obj

def cylinder(name, r, depth, xyz, mat, sides=64):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides,radius=r,depth=depth,location=xyz)
    return finish(name, mat)

def rail(name, start, end, radius, mat):
    from mathutils import Vector
    a,b = Vector(start),Vector(end)
    obj = cylinder(name,radius,(b-a).length,(a+b)*.5,mat,16)
    obj.rotation_euler = (b-a).to_track_quat('Z','Y').to_euler()

def join_group(name):
    items = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.get('done') is None]
    bpy.ops.object.select_all(action='DESELECT')
    for o in items:
        o.select_set(True)
    bpy.context.view_layer.objects.active = items[0]
    bpy.ops.object.join()
    obj=bpy.context.object
    obj.name=name
    obj['done']=True
    return obj

ring("Outer lip", .98, .085, -.11, alloy)
ring("Inner lip", .85, .062, -.1, alloy)
ring("Sealing bead", .9, .033, -.05, rubber)
for i in range(24):
    a=tau*i/24
    cylinder("Bolt", .032, .035, (.98*cos(a),.98*sin(a),-.032),rubber,6)
frame=join_group("DockingFrame")

cylinder("Panel", .80,.10,(0,0,-.15),paint)
ring("Panel rim", .765,.032,-.085,alloy)
for x in [-.52,.52]:
    for y in [-.16,.16]:
        rail("Stand",(x,y,-.11),(x,y,-.025),.034,alloy)
    rail("Grip",(x,-.16,-.025),(x,.16,-.025),.033,handle)
for i in range(8):
    a=tau*i/8
    cylinder("Door fixing",.025,.014,(.69*cos(a),.69*sin(a),-.088),alloy,8)
door=join_group("HatchDoor")

# Blender +Z becomes glTF +Z after rotating the authored face towards Blender -Y.
root=bpy.data.objects.new("Hatch",None)
bpy.context.collection.objects.link(root)
root.rotation_euler.x=pi/2
for obj in [frame,door]: obj.parent=root
bpy.ops.export_scene.gltf(filepath=str(OUTPUT/"hatch.glb"),export_format='GLB',export_extras=False)
