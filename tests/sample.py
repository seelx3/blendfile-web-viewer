"""動作の確認に使う、簡単な形の .blend を作る。 python tests/sample.py <書き出す .blend>

pip install bpy が必要。丸い頭・瞳・まつげに、同じ名前の調整用シェイプキーを入れる。頭の横に、ボーンで動く腕と、手に付いた玉を置く。
できたファイルはコミットしない(.gitignore で *.blend を除いている)。
"""
import math
import sys
from pathlib import Path

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)


def add(name, radius, place, color, keys, scale=(1, 1, 1)):
    """keys は { 名前: (頂点を動かす関数, 最小, 最大, 値) }。"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=radius, location=place, scale=scale)
    bpy.ops.object.transform_apply(location=True, scale=True)
    ob = bpy.context.object
    ob.name = ob.data.name = name
    bpy.ops.object.shade_smooth()
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*color, 1)
    ob.data.materials.append(material)
    ob.shape_key_add(name='Basis')
    for key_name, (move, low, high, value) in keys.items():
        key = ob.shape_key_add(name=key_name, from_mix=False)
        for vertex, point in zip(ob.data.vertices, key.data):
            point.co = move(*vertex.co)
        key.slider_min, key.slider_max, key.value = low, high, value
    return ob


def eye_size(x, y, z):
    """目の中心から広げる。頭では目のまわりだけが動く。"""
    side = 0.4 if x > 0 else -0.4
    near = max(0, 1 - ((x - side) ** 2 + (z - 0.1) ** 2) ** 0.5 / 0.5) if y < 0 else 0
    return side + (x - side) * (1 + 0.5 * near), y - 0.05 * near, 0.1 + (z - 0.1) * (1 + 0.5 * near)


def cheek(x, y, z):
    return x * (1 + 0.3 * max(0, 1 - abs(z + 0.4) / 0.5)), y, z


def same(x, y, z):
    return x, y, z


head = add('頭', 1, (0, 0, 0), (0.9, 0.65, 0.5), {
    '目_大きさ': (eye_size, -1, 1, 0), '頬_幅': (cheek, -1, 1, 0), '口_開き': (same, 0, 1, 0), '無効': (cheek, 0, 1, 0.5),
})
head.data.shape_keys.key_blocks['無効'].mute = True
for name, side in (('瞳.L', 0.4), ('瞳.R', -0.4)):
    # 範囲は頭より狭くしておく。頬_幅 は、瞳の頂点を動かさない
    add(name, 0.16, (side, -0.88, 0.1), (0.05, 0.15, 0.5), {'目_大きさ': (eye_size, -0.5, 0.5, 0), '頬_幅': (same, -1, 1, 0)})
add('まつげ', 0.2, (0.4, -0.85, 0.28), (0.02, 0.02, 0.02), {'目_大きさ': (eye_size, -1, 1, 0.35), 'まつげ_長さ': (lambda x, y, z: (x, y * 1.2, z), 0, 1, 0)}, (1, 1, 0.2))

# 腕。大きさの違うアーマチュアに、少し曲げて保存したポーズと、「回転を継承」がオフのボーンを入れる
bpy.ops.object.armature_add(enter_editmode=True, location=(1.2, 0, -0.6))
rig = bpy.context.object
rig.name = '骨組み'
rig.scale = (0.5, 0.5, 0.5)
edit = rig.data.edit_bones
edit.remove(edit[0])
parent = None
for name, x in (('上腕', 0), ('前腕', 1), ('手', 2)):
    bone = edit.new(name)
    bone.head, bone.tail = (x, 0, 0), (x + 1, 0, 0)
    bone.parent, parent = parent, bone
edit['手'].use_inherit_rotation = False
bpy.ops.object.mode_set(mode='OBJECT')
rig.pose.bones['前腕'].rotation_mode = 'XYZ'
rig.pose.bones['前腕'].rotation_euler = (0.2, 0, 0.1)

bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.15, depth=1.5, location=(1.95, 0, -0.6), rotation=(0, math.pi / 2, 0))
arm = bpy.context.object
arm.name = arm.data.name = '腕'
bpy.ops.object.transform_apply(location=True, rotation=True)
bpy.ops.object.mode_set(mode='EDIT')
for i in range(1, 15):  # 長さの方向に細かく分ける
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.bisect(plane_co=(1.2 + i * 0.1, 0, 0), plane_no=(1, 0, 0))
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
for i, name in enumerate(('上腕', '前腕', '手')):
    group = arm.vertex_groups.new(name=name)
    for vertex in arm.data.vertices:
        weight = min(1, max(0, 1.5 - abs((vertex.co.x - 1.2) / 0.5 - i - 0.5) * 1.5))
        if weight:
            group.add([vertex.index], weight, 'REPLACE')
arm.modifiers.new('骨組み', 'ARMATURE').object = rig

bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.2, location=(2.75, 0, -0.6))
ball = bpy.context.object
ball.name = ball.data.name = '玉'
bpy.context.view_layer.update()
place = ball.matrix_world.copy()
ball.parent, ball.parent_type, ball.parent_bone = rig, 'BONE', '手'
bpy.context.view_layer.update()
ball.matrix_world = place
bpy.ops.wm.save_as_mainfile(filepath=str(Path(sys.argv[1]).resolve()))
