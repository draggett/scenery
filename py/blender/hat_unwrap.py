"""A hat's reduced mesh (TripoSG's shape) given a flat layout for its picture (24 Dec; py/hats.py paints it):
  Blender --background --python py/blender/hat_unwrap.py -- IN.obj OUT.npz"""
import sys, bpy, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=a[0], forward_axis='NEGATIVE_Z', up_axis='Y')
o = bpy.context.selected_objects[0]; bpy.context.view_layer.objects.active = o
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.0, correct_aspect=True)
bpy.ops.object.mode_set(mode='OBJECT')
m = o.data; n = len(m.polygons)
P = np.empty(3 * len(m.vertices)); m.vertices.foreach_get('co', P)
F = np.empty(3 * n, int); m.loops.foreach_get('vertex_index', F)
U = np.empty(6 * n); m.uv_layers.active.data.foreach_get('uv', U)
np.savez(a[1], P=P.reshape(-1, 3), F=F.reshape(-1, 3), U=U.reshape(-1, 3, 2)); print('hat', len(m.vertices), n)
