"""
Guide pictures for the castle's horses (Dave, 13 Dec: "prompts for Gemini images, use the server and TripoSG to create a
model, then texture it from the Gemini images, and then fit a skeleton based upon the animated Quaternius models"):
Quaternius's animated horse (CC0, from his Ultimate Animated Animal Pack, via poly.pizza) standing in its rest pose,
scaled to a horse `--withers` metres high at the withers, seen from its left side, the front and behind, orthographic, on
pure white, lit flat and evenly. All three at the same scale, centre and picture size, so what Gemini draws over them,
and the shape TripoSG makes from that, line up with the skeleton they are to be fitted to.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/horse_guides.py -- HORSE.glb OUT_DIR [--px 1536] [--withers 1.52]

Writes OUT_DIR/horse-{side,front,back}.png and horse-frame.json: the camera's orthographic scale and centre, the scale
the model was given, and which way it faces, to map the pictures back onto it.
"""
import bpy, sys, os, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
px = int(argv[argv.index('--px') + 1]) if '--px' in argv else 1536
withers = float(argv[argv.index('--withers') + 1]) if '--withers' in argv else 1.52   # (15 hands: a palfrey)
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
arm.animation_data_clear() if arm.animation_data else None
for pb in arm.pose.bones: pb.matrix_basis.identity()          # (the rest pose)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
bpy.context.view_layer.update()

def world_pts():
    dg = bpy.context.evaluated_depsgraph_get(); P = []
    for o in meshes:
        e = o.evaluated_get(dg); P += [e.matrix_world @ v.co for v in e.data.vertices]
    return P
P = world_pts()
# the withers: the top of the back over the front legs (the highest point of the body behind the neck); the
# head and ears stand higher, so it is found as the highest point between the front shoulder bones and the middle
fs = [arm.matrix_world @ arm.data.bones[b].head_local for b in ('FrontShoulder.L', 'FrontShoulder.R')]
bk = [arm.matrix_world @ arm.data.bones[b].head_local for b in ('BackShoulder.L', 'BackShoulder.R')]
fx = (fs[0] + fs[1]) / 2; bx = (bk[0] + bk[1]) / 2
ax = (fx - bx); ax.z = 0; ax.normalize()                      # (nose-ward, level)
along = lambda p: (p - bx).dot(ax)
L = along(fx)
lo_z = min(p.z for p in P)
wz = max(p.z for p in P if 0.75 * L < along(p) < 1.05 * L and abs((p - bx).cross(ax).z) < 0.15 * L)
k = withers / (wz - lo_z)
arm.scale = arm.scale * k
arm.location = arm.location * k
bpy.context.view_layer.update()
P = world_pts()
lo = Vector((min(p.x for p in P), min(p.y for p in P), min(p.z for p in P)))
hi = Vector((max(p.x for p in P), max(p.y for p in P), max(p.z for p in P)))
arm.location -= Vector((0, 0, lo.z)); bpy.context.view_layer.update()
P = world_pts(); lo.z, hi.z = min(p.z for p in P), max(p.z for p in P)
c = (lo + hi) / 2
ext = max(hi.x - lo.x, hi.y - lo.y)
scale = max(ext * 1.1, (hi.z - lo.z) * 1.1 / 0.75)              # (the frame 4:3, its width the ortho scale)
facing = 'x' if abs(ax.x) > abs(ax.y) else 'y'; sgn = 1 if (ax.x if facing == 'x' else ax.y) > 0 else -1

for o in meshes:                                              # (flat colours, no shine)
    for slot in o.material_slots:
        m = slot.material
        if m and m.use_nodes:
            b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if b:
                b.inputs['Roughness'].default_value = 1.0
                for kk in ('Specular IOR Level', 'Specular'):
                    if kk in b.inputs: b.inputs[kk].default_value = 0.0

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
H = round(px * 0.75)
sc.render.resolution_x, sc.render.resolution_y = px, H
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('white'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1.0
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = scale; cam.data.clip_end = 100
# the horse's nose along +ax; its left side is to the left of that, looking down
fwd = Vector((ax.x, ax.y, 0)); left = Vector((-ax.y, ax.x, 0))
def look(pos, target):
    cam.location = pos; d = (target - pos).normalized()
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
for view, d in (('side', left), ('front', fwd), ('back', -fwd)):
    look(c + d * 20, c)
    sc.render.filepath = os.path.join(out, f'horse-{view}.png')
    bpy.ops.render.render(write_still=True)
json.dump({'source': os.path.basename(src), 'scale': k, 'withers': withers, 'ortho_scale': scale, 'centre': list(c),
           'px': [px, H], 'nose': list(fwd), 'left': list(left), 'length': hi.x - lo.x if facing == 'x' else hi.y - lo.y,
           'height': hi.z - lo.z}, open(os.path.join(out, 'horse-frame.json'), 'w'), indent=1)
print('horse guides: scale', round(k, 4), 'height', round(hi.z - lo.z, 3), 'length', round(max(hi.x - lo.x, hi.y - lo.y), 3))
