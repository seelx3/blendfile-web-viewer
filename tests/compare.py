"""Blender が計算したメッシュと、このビューアの計算を照合する。

pip install bpy (または Blender に付属の Python)と Node.js が必要。

python tests/compare.py [--pose] <.blend またはフォルダ>...

表示中のメッシュごとに、頂点の位置(ワールド座標)と角の法線を比べる。ビューアが再現できないと
知らせたオブジェクト(未対応のモディファイアなど)は「対象外」にする。--pose を付けると、どちらでもボーンを
同じだけ回してから比べる(コンストレイントのあるアーマチュアは、ビューアでは計算し直さないので回さない。
レスト位置で保存したものも、Blender では動かないので回さない)。
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler

HERE = Path(__file__).resolve().parent


def turn_bones():
    """ボーンを、保存されたポーズから回す。戻り値は dump.js に渡す回転の一覧。"""
    turns = {}
    for ob in bpy.context.view_layer.objects:
        if ob.type != 'ARMATURE' or ob.data.pose_position == 'REST' or any(b.constraints for b in ob.pose.bones):
            continue
        for i, bone in enumerate(ob.pose.bones):
            angles = [(25, -15, 40), (0, 0, 0), (0, 0, -70)][i % 3]
            if any(angles):
                bone.matrix_basis = bone.matrix_basis @ Euler([math.radians(a) for a in angles]).to_matrix().to_4x4()
                turns.setdefault(ob.name, {})[bone.name] = angles
    bpy.context.view_layer.update()
    return turns


def blender_meshes():
    graph = bpy.context.evaluated_depsgraph_get()
    out = {}
    for ob in bpy.context.view_layer.objects:
        if ob.type != 'MESH':
            continue
        entry = {'visible': ob.visible_get()}
        if entry['visible']:
            mesh = ob.evaluated_get(graph).to_mesh()
            world = np.array(ob.evaluated_get(graph).matrix_world)
            points = np.empty(len(mesh.vertices) * 3, np.float32)
            mesh.vertices.foreach_get('co', points)
            entry['positions'] = points.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]
            if hasattr(mesh, 'calc_normals_split'):
                mesh.calc_normals_split()
            normals = np.empty(len(mesh.loops) * 3, np.float32)
            mesh.loops.foreach_get('normal', normals)
            entry['normals'] = normals.reshape(-1, 3)
        out[ob.name] = entry
    return out


def compare(path, pose):
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=True)
    turns = turn_bones() if pose else {}
    ours = json.loads(subprocess.run(['node', HERE / 'dump.js', path, *([json.dumps(turns)] if turns else [])], check=True, capture_output=True, text=True).stdout)
    bad = 0
    for name, expected in blender_meshes().items():
        got = ours['objects'].get(name)
        label = f'{path.name}: {name}'
        if got is None:
            skipped = any(name in n[1:] for n in ours['notices'])
            print(f'{"対象外" if skipped else "NG"} {label}: ビューアに無い')
            bad += not skipped
            continue
        if got['visible'] != expected['visible']:
            print(f'NG {label}: 表示の状態が違う')
            bad += 1
        if not expected['visible']:
            continue
        if any(name in n[1:] for n in ours['notices']):
            print(f'対象外 {label}')
            continue
        a, b = expected['positions'], np.array(got['positions'], np.float64).reshape(-1, 3)
        if a.shape != b.shape:
            print(f'NG {label}: 頂点の数が違う {len(a)} / {len(b)}')
            bad += 1
            continue
        size = max(np.ptp(a, axis=0).max(), 1e-6) if len(a) else 1
        gap = np.abs(a - b).max() / size if len(a) else 0
        n = np.array(got['normals'], np.float64).reshape(-1, 3)
        m = expected['normals']
        turn = np.degrees(np.arccos(np.clip((n * m).sum(1) / np.maximum(np.linalg.norm(n, axis=1) * np.linalg.norm(m, axis=1), 1e-9), -1, 1))) if len(n) else np.zeros(1)
        # つぶれた面の法線は決まらないので、ごく少数の外れは許す
        ok = gap < 1e-4 and np.percentile(turn, 99) < 1
        bad += not ok
        print(f'{"OK" if ok else "NG"} {label}: 頂点{len(a)} 位置の差{gap:.1e} 法線の差 99%点{np.percentile(turn, 99):.2f}° 最大{turn.max():.2f}°')
    return bad


files = [f for arg in sys.argv[1:] if arg != '--pose' for f in (sorted(Path(arg).rglob('*.blend')) if Path(arg).is_dir() else [Path(arg)])]
failed = sum(compare(f, '--pose' in sys.argv) for f in files)
print(f'{len(files)}ファイル、NG {failed}件')
sys.exit(bool(failed))
