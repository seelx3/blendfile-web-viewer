/*
 * 面に重ねるワイヤーフレーム。線は別に描かず、面を塗るときに三角形の縁へ色を付ける。
 * そのため、奥の線や、隠した裏面の線は出ず、形を変えた後も面とずれない。使うのは view.js。
 *
 *   Wire.draw(material)   // 塗りに線を足す。Toon.shade() の後に呼ぶ。頂点が3つずつで1つの三角形になる、番号なしの形に使う
 *   Wire.size(ratio)      // 画面の1画素(CSS)が、描画の何画素か
 */
(function (root) {
  'use strict';

  const WIDTH = 1; // 線の太さ(CSSの画素)。となり合う三角形が、半分ずつ描く

  const uniforms = { wireWidth: { value: WIDTH }, wireRatio: { value: 1 } };

  function size(ratio) {
    uniforms.wireWidth.value = WIDTH * ratio;
    uniforms.wireRatio.value = ratio;
  }

  const LINES = /* glsl */`
// それぞれの辺までの距離と、その辺から見た三角形の高さ(画素)
vec3 wireSlope = max(vec3(length(vec2(dFdx(wireCorner.x), dFdy(wireCorner.x))), length(vec2(dFdx(wireCorner.y), dFdy(wireCorner.y))), length(vec2(dFdx(wireCorner.z), dFdy(wireCorner.z)))), 1e-6);
vec3 wireCover = clamp(wireWidth * 0.5 + 0.5 - wireCorner / wireSlope, 0.0, 1.0);
// 三角形が小さく見える所では薄くして、線で塗りつぶさない
wireCover *= 0.15 + 0.7 * smoothstep(2.0, 10.0, 1.0 / wireSlope / wireRatio);
// 明るい面には黒、暗い面には白。陰の境目で線の色が変わらないよう、陰を付ける前の色で決める
float wireTone = dot(WIRE_BASE, vec3(0.2126, 0.7152, 0.0722));
outgoingLight = mix(outgoingLight, vec3(wireTone < 0.1 ? 1.0 : 0.0), max(wireCover.x, max(wireCover.y, wireCover.z)));
`;

  function program(shader) {
    Object.assign(shader.uniforms, uniforms);
    const code = shader.fragmentShader, end = '#include <opaque_fragment>';
    if (!code.includes(end)) throw new Error('three.js のシェーダーの形が変わっている');
    const base = code.includes('totalEmissiveRadiance') ? 'diffuseColor.rgb + totalEmissiveRadiance' : 'diffuseColor.rgb';
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 wireCorner;\nvoid main() {\nint wireIndex = gl_VertexID % 3;\nwireCorner = vec3(wireIndex == 0, wireIndex == 1, wireIndex == 2);');
    shader.fragmentShader = code
      .replace('void main() {', 'varying vec3 wireCorner;\nuniform float wireWidth, wireRatio;\nvoid main() {')
      .replace(end, LINES.replace('WIRE_BASE', base) + end);
  }

  function draw(material) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => { before.call(material, shader, renderer); program(shader); };
    // three.js は関数の中身の文字で見分けるので、元の処理が違うものを同じシェーダーとみなさせない
    material.customProgramCacheKey = () => `wire ${before}`;
    return material;
  }

  root.Wire = { size, draw };
})(globalThis);
