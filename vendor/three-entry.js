/*
 * three.js のうち使う部分だけを、file:// でも動く1つのファイル(vendor/three.js)にまとめるための入口。
 * index.html はこのファイルを読み込まない。three.js を更新するときだけ、別のフォルダで次を実行する。
 *
 *   npm install three@0.188.0 esbuild
 *   npx esbuild <このファイル> --bundle --minify --format=iife --global-name=THREE --legal-comments=inline --outfile=<vendor/three.js>
 */
export {
  AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DepthTexture, DirectionalLight, DoubleSide, Euler, FrontSide, GridHelper, Group,
  HemisphereLight, LineBasicMaterial, LineSegments, Matrix4, Box3, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera,
  PlaneGeometry, Quaternion, RepeatWrapping, Scene, SRGBColorSpace, Texture, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
export { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
export { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
