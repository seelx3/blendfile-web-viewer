/*
 * トゥーン表示のシェーダー。lilToon の影の仕組みに近づけている。画面は shading.js、使うのは view.js。
 *
 *   Toon.set({ range: 40, outline: 0 })   // 見た目の設定。値の意味と初期値は DEFAULTS
 *   Toon.shade(material)                  // MeshStandardMaterial を、影が段で分かれる塗りにする
 *   Toon.line(material)                   // MeshBasicMaterial を、輪郭線にする。頂点を outward の向きへ押し出す
 *   Toon.back(material)                   // MeshBasicMaterial を、隠した裏面の奥行きだけを描くものにする
 *   Toon.hide(texture)                    // その奥行き。これより奥の輪郭線を描かない。null なら、すべて描く
 *   Toon.outward(positions, merged)       // 押し出す向き。positions は3つずつで1つの三角形、merged は一緒に動く頂点の番号
 *
 * lilToon の設定は .blend に入っていないので、影色などはすべてのマテリアルで共通の値を使う。
 * 光の明るさはいつも1とみなす。そのため、暗い所での黒つぶれや、白飛びは起きない。
 */
(function (root) {
  'use strict';

  const { THREE } = root;

  const DEFAULTS = {
    range: 50, // 影の範囲(%)
    blur: 10, // 影の境界のぼかし(%)
    strength: 100, // 影の濃さ(%)
    across: -30, // 光の向き(度)。カメラから見た左右。負が左
    up: 35, // 光の向き(度)。上下
    outline: 1.5, // 輪郭線の太さ(画素)
    rim: 0, // リムライトの強さ(%)
  };
  const THICKEST = 0.0015; // 引いて見たときの、線1画素分の太さの上限。モデルの大きさに対する比

  const color = (r, g, b) => ({ value: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace) });
  // すべてのマテリアルで共有する。値を変えたら、描き直すだけで反映される
  const uniforms = {
    toonLight: { value: new THREE.Vector3() },
    toonRange: { value: 0 }, toonBlur: { value: 0 }, toonStrength: { value: 0 }, toonRim: { value: 0 },
    toonFirst: color(0.82, 0.76, 0.85), toonSecond: color(0.68, 0.66, 0.79), // 影色1、影色2
    toonEdge: color(1, 0.1, 0), // 境界の色。成分ごとの、明るい側に寄せる割合
    toonRimColor: color(0.66, 0.5, 0.48),
    lineWidth: { value: 0 }, lineHeight: { value: 1 }, lineLimit: { value: 1 },
    lineBacks: { value: null }, lineHide: { value: false },
  };
  const BACK = 1; // THREE.BackSide。vendor/three.js には入れていない
  const LINE = [0.6, 0.56, 0.73]; // 輪郭線の色。元の色に掛ける

  function set(values) {
    const v = { ...DEFAULTS, ...values }, turn = Math.PI / 180, flat = Math.cos(v.up * turn);
    uniforms.toonLight.value.set(Math.sin(v.across * turn) * flat, Math.sin(v.up * turn), Math.cos(v.across * turn) * flat);
    uniforms.toonRange.value = v.range / 100;
    uniforms.toonBlur.value = v.blur / 100;
    uniforms.toonStrength.value = v.strength / 100;
    uniforms.toonRim.value = v.rim / 100;
    uniforms.lineWidth.value = v.outline;
  }
  set();

  /** 線の太さを画素で決めるための、表示の高さ(CSSの画素)とモデルの大きさ。 */
  function size(height, reach) {
    uniforms.lineHeight.value = height;
    uniforms.lineLimit.value = reach * THICKEST;
  }

  const SHADE_HEAD = /* glsl */`
uniform vec3 toonLight, toonFirst, toonSecond, toonEdge, toonRimColor;
uniform float toonRange, toonBlur, toonStrength, toonRim;
// ぼかしが0でも、画面の1画素分はなだらかにして、ぎざぎざを防ぐ
float toonStep(float value, float border, float blur, float spread) {
  float low = clamp(border - blur * 0.5 - spread, 0.0, 1.0), high = clamp(border + blur * 0.5, 0.0, 1.0);
  return clamp((value - low) / max(high - low + fwidth(value), 1e-4), 0.0, 1.0);
}
`;
  const SHADE = /* glsl */`
vec3 toonBase = diffuseColor.rgb;
float toonFacing = dot(normal, toonLight) * 0.5 + 0.5;
float toonLit = toonStep(toonFacing, toonRange, toonBlur, 0.0);
float toonLit2 = toonStep(toonFacing, toonRange * 0.3, toonBlur, 0.0);
float toonNear = toonStep(toonFacing, toonRange, toonBlur, 0.08);
// 範囲が0なら、影を付けない
float toonOn = toonStrength * step(0.001, toonRange);
vec3 toonShade = toonBase * mix(toonSecond, toonFirst, toonLit2);
toonShade = mix(toonShade, toonBase, toonNear * toonEdge);
vec3 outgoingLight = mix(toonBase, mix(toonShade, toonBase, toonLit), toonOn);
float toonGrazing = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.5);
outgoingLight += toonRimColor * toonStep(toonGrazing, 0.5, 0.65, 0.0) * toonRim * mix(0.5, 1.0, toonLit);
outgoingLight += totalEmissiveRadiance;
`;

  function shadeProgram(shader) {
    Object.assign(shader.uniforms, uniforms);
    const code = shader.fragmentShader, from = code.indexOf('#include <lights_physical_fragment>'), to = code.indexOf('#include <opaque_fragment>');
    if (from < 0 || to < 0) throw new Error('three.js のシェーダーの形が変わっている');
    shader.fragmentShader = code.slice(0, from).replace('void main() {', `${SHADE_HEAD}void main() {`) + SHADE + code.slice(to);
  }

  function lineProgram(shader) {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec3 outward;\nuniform float lineWidth, lineHeight, lineLimit;\nvoid main() {')
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
// 画面の1画素が、この奥行きでどれだけの長さか
float linePixel = 2.0 / lineHeight / projectionMatrix[1][1] * (isOrthographic ? 1.0 : max(-mvPosition.z, 0.0));
vec3 lineWay = normalMatrix * outward;
mvPosition.xyz += lineWay / max(length(lineWay), 1e-6) * lineWidth * min(linePixel, lineLimit);
gl_Position = projectionMatrix * mvPosition;`);
    // 輪郭線は裏面を押し出したものなので、面の開いた所では、隠した裏面を塗りつぶしてしまう。その分を除く
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', /* glsl */`uniform highp sampler2D lineBacks;
uniform bool lineHide;
bool lineBehind(int x, int y) { return gl_FragCoord.z >= texelFetch(lineBacks, ivec2(gl_FragCoord.xy) + ivec2(x, y), 0).r; }
void main() {
// 縁の1画素は残す。除くと、なめらかにした面の縁に、線の下の色が点々と出る
if (lineHide && lineBehind(0, 0) && lineBehind(1, 0) && lineBehind(-1, 0) && lineBehind(0, 1) && lineBehind(0, -1)) discard;`);
  }

  function shade(material) { material.onBeforeCompile = shadeProgram; return material; }

  function line(material) {
    material.onBeforeCompile = lineProgram;
    material.side = BACK;
    material.color.multiply(new THREE.Color().setRGB(...LINE, THREE.SRGBColorSpace));
    return material;
  }

  function back(material) {
    material.side = BACK;
    material.colorWrite = false;
    // 輪郭線とほぼ同じ奥行きになるので、少し手前にする
    material.polygonOffset = true;
    material.polygonOffsetFactor = material.polygonOffsetUnits = -2;
    return material;
  }

  function hide(texture) {
    uniforms.lineBacks.value = texture;
    uniforms.lineHide.value = Boolean(texture);
  }

  /**
   * 面の向きを、merged の番号が同じ頂点で平均する。陰影用の法線は角や継ぎ目で分かれていて、そのまま押し出すと線が切れる。
   * 表と裏が同じ位置にある薄い板では平均が打ち消し合うので、面の向きから大きく外れたら、面の向きを使う。
   */
  function outward(p, merged, out = new Float32Array(p.length)) {
    const sum = new Float32Array(p.length), faces = new Float32Array(p.length / 3);
    const side = [0, 0, 0, 0, 0, 0, 0, 0, 0], long = [0, 0, 0]; // 3つの辺と、その長さ
    for (let t = 0; t < p.length; t += 9) {
      for (let k = 0; k < 3; k++) {
        const a = t + k * 3, b = t + ((k + 1) % 3) * 3;
        for (let i = 0; i < 3; i++) side[k * 3 + i] = p[b + i] - p[a + i];
        long[k] = Math.hypot(side[k * 3], side[k * 3 + 1], side[k * 3 + 2]) || 1;
      }
      const x = side[1] * side[5] - side[2] * side[4], y = side[2] * side[3] - side[0] * side[5], z = side[0] * side[4] - side[1] * side[3], l = Math.hypot(x, y, z);
      if (!l) continue;
      faces.set([x / l, y / l, z / l], t / 3);
      for (let k = 0; k < 3; k++) {
        // 頂点の角度で重みを付け、三角形の分け方に左右されないようにする
        const n = (k + 2) % 3, cos = -(side[k * 3] * side[n * 3] + side[k * 3 + 1] * side[n * 3 + 1] + side[k * 3 + 2] * side[n * 3 + 2]) / (long[k] * long[n]);
        const weight = Math.acos(Math.max(-1, Math.min(1, cos))) / l, at = merged[t / 3 + k] * 3;
        sum[at] += x * weight; sum[at + 1] += y * weight; sum[at + 2] += z * weight;
      }
    }
    for (let i = 0; i < merged.length; i++) {
      const at = merged[i] * 3, f = Math.floor(i / 3) * 3, l = Math.hypot(sum[at], sum[at + 1], sum[at + 2]) || 1;
      const flat = !faces[f] && !faces[f + 1] && !faces[f + 2]; // つぶれた面には向きが無い
      const own = !flat && (sum[at] * faces[f] + sum[at + 1] * faces[f + 1] + sum[at + 2] * faces[f + 2]) / l < 0.1;
      for (let a = 0; a < 3; a++) out[i * 3 + a] = own ? faces[f + a] : sum[at + a] / l;
    }
    return out;
  }

  root.Toon = { DEFAULTS, set, size, shade, line, back, hide, outward };
})(globalThis);
