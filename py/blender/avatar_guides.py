"""
Guide pictures for dressing a Rocketbox body with Gemini (Dave, 10 Dec: "Yes, render guides"; notes/medieval-avatars.md):
the body in its rest pose (an A-pose), front and back, orthographic, on pure white, lit flat and evenly, the
whole figure in frame with the same scale and placement in both views, so what Gemini draws over them can be
projected back onto the body.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/avatar_guides.py -- Sports_Male_01 OUT_DIR [--px 2048]

Writes OUT_DIR/<name>-front.png, -back.png and -side.png (the figure's left side) (the frame fitted to the arm span), and <name>-frame.json: the camera's
orthographic scale and centre, to map the pictures back onto the body.
"""
import bpy, sys, os, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
name, out = argv[0], argv[1]
px = int(argv[argv.index('--px') + 1]) if '--px' in argv else 2048
RB = '../head/data/avatars/rocketbox/Assets/Avatars'
fbx = next(os.path.join(RB, g, name, 'Export', f'{name}.fbx') for g in ('Adults', 'Professions') if os.path.exists(os.path.join(RB, g, name, 'Export', f'{name}.fbx')))
tex_dir = os.path.join(os.path.dirname(os.path.dirname(fbx)), 'Textures')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, use_anim=False, automatic_bone_orientation=False)
# the textures: the FBX names them by a Windows path; find each by its file name
for im in bpy.data.images:
    p = os.path.join(tex_dir, os.path.basename(im.filepath.replace('\\', '/')))
    if os.path.exists(p): im.filepath = p; im.reload()
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
# keep the colour maps only (no specular or normal maps: flat, even shading for Gemini)
for o in meshes:
    for slot in o.material_slots:
        m = slot.material
        if not m or not m.use_nodes: continue
        nt = m.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        col = next((l.from_node for l in nt.links if bsdf and l.to_node == bsdf and l.to_socket.name == 'Base Color'), None)
        for l in list(nt.links):
            if bsdf and l.to_node == bsdf and l.to_socket.name not in ('Base Color', 'Alpha'): nt.links.remove(l)
        if bsdf:
            bsdf.inputs['Roughness'].default_value = 1.0
            for k in ('Specular IOR Level', 'Specular'):
                if k in bsdf.inputs: bsdf.inputs[k].default_value = 0.0
        if col is None and bsdf is not None: pass
# the figure's box, in the world
dg = bpy.context.evaluated_depsgraph_get()
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
c = (lo + hi) / 2
H = hi.z - lo.z
FH, FW = H * 1.08, max(hi.x - lo.x, hi.y - lo.y) * 1.06   # the frame: a margin round the head, feet and hands
scale = max(FH, FW)

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = round(px * FW / FH), px
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('white'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1.0   # an even white dome: flat light

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = scale; cam.data.clip_end = 100
# which way the figure faces: Rocketbox faces -y in Blender after import (checked from the head's nose)
head = max((o for o in meshes), key=lambda o: max((o.matrix_world @ Vector(b)).z for b in o.bound_box))
nose = max(((head.matrix_world @ v.co) for v in head.data.vertices if (head.matrix_world @ v.co).z > hi.z - 0.2), key=lambda p: -p.y)
front = -1 if nose.y < c.y else 1   # the camera on the side the face is on
for view, sgn in (('front', front), ('back', -front), ('side', 0)):
    if sgn == 0:
        # a true profile of the figure's left side, at the same scale and height (Dave, 13 Dec: the side
        # pictures had come back as three-quarter views that had to be solved for; a guide holds Gemini to it)
        cam.location = (c.x - front * 10, c.y, c.z)
        cam.rotation_euler = (math.pi / 2, 0, -front * math.pi / 2)
    else:
        cam.location = (c.x, c.y + sgn * 10, c.z)
        cam.rotation_euler = (math.pi / 2, 0, 0 if sgn < 0 else math.pi)
    sc.render.filepath = os.path.join(out, f'{name.lower()}-{view}.png')
    bpy.ops.render.render(write_still=True)
json.dump({'body': name, 'ortho_scale': scale, 'centre': list(c), 'height': H, 'px': [round(px * FW / FH), px], 'front_from': '-y' if front < 0 else '+y', 'side_from': '+x' if front < 0 else '-x'},
          open(os.path.join(out, f'{name.lower()}-frame.json'), 'w'), indent=1)
print('guides', name, 'height', round(H, 3))
