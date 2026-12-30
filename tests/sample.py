"""動作の確認に使う、簡単な形の .blend を作る。 python tests/sample.py <書き出す .blend>

pip install bpy が必要。丸い頭・瞳・まつげに、同じ名前の調整用シェイプキーを入れる。
できたファイルはコミットしない(.gitignore で *.blend を除いている)。
"""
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
bpy.ops.wm.save_as_mainfile(filepath=str(Path(sys.argv[1]).resolve()))
