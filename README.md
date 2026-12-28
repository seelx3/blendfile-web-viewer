# Blend File Web Viewer

English | [日本語](README.ja.md)

[![Deployment status](https://github.com/seelx3/blendfile-web-viewer/actions/workflows/pages.yml/badge.svg)](https://seelx3.github.io/blendfile-web-viewer/)

Preview Blender `.blend` files in your browser, without installing Blender. It is made with avatar projects in mind: textures, poses, and shape keys are shown.

**This is an unofficial tool. It is not affiliated with or endorsed by the Blender Foundation.**

## Features

- Open `.blend` files, including compressed ones
- Show meshes with their materials and textures (packed in the file, or added as separate images)
- Show the saved pose, and move shape keys with sliders
- Show or hide objects, back faces, bones, the wireframe, and the grid
- List what could not be reproduced for each file
- Install it as an app and use it offline
- English and Japanese interface (English by default; switch with "EN / 日本語" at the top right, and your browser remembers the choice)

All files are processed inside your browser and are never uploaded.

## Usage

Open https://seelx3.github.io/blendfile-web-viewer/ in your browser and drop a `.blend` file on the page. The site is hosted on GitHub Pages and is updated automatically from the `main` branch.

To use it like a separate app, install it:

- **Android (Chrome):** open the site, then choose "Add to Home screen" or "Install app" from the ⋮ menu.
- **iPhone and iPad (Safari):** open the site, then choose "Add to Home Screen" from the share menu.
- **PC (Chrome or Edge):** open the site, then click the install icon in the address bar.

After the first visit, the viewer also works offline. When a new version is published, it is downloaded in the background and used the next time you open the viewer. To open a `.blend` file in the installed app, start the viewer and choose the file from there.

To run it locally, download this repository and open `index.html` in your browser. Either way, there is nothing to build or install.

If the textures are separate files, drop the whole project folder, or add the images later with "Add textures". They are matched by file name. For the controls, click "Help" at the top right.

## Notes

- This is an early version. It has been checked with files saved by Blender 2.80 to 5.3.
- The Mirror, Armature, and Smooth by Angle modifiers are applied. Others, such as Subdivision Surface and Solidify, are not, and "Preserve Volume" is ignored.
- Materials are approximated from the shader nodes, so toon shaders and complex node setups look different from Blender.
- Images in PSD, EXR, DDS, and TIFF format cannot be shown.
- Constraints on objects, curves, text, hair, collection instances, and data linked from other `.blend` files are not supported.
- The animation is not played. The pose at the time of saving is shown.

## Development

`js/blend.js` reads the file container, `js/mesh.js` and `js/scene.js` turn its contents into shapes and materials, and `js/view.js` draws them.

- `python tests/compare.py <file or folder>` compares vertex positions and normals with Blender's own results. It needs Node.js and the `bpy` package.
- `node tests/i18n.js` checks for missing or unused translations.
- `node tests/offline.js` checks that every file the page uses is saved for offline use.

## Third-party software

- [three.js](https://github.com/mrdoob/three.js) (MIT License, [license text](vendor/three-LICENSE.txt))
- [fzstd](https://github.com/101arrowz/fzstd) (MIT License, [license text](vendor/fzstd-LICENSE.txt))

## License

The code is released under the [MIT License](LICENSE). The copies in `vendor/` are covered by their own licenses, linked above.
