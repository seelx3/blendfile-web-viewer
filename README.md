# Blend File Web Viewer

English | [日本語](README.ja.md)

[![Deployment status](https://github.com/seelx3/blendfile-web-viewer/actions/workflows/pages.yml/badge.svg)](https://seelx3.github.io/blendfile-web-viewer/)

Preview Blender `.blend` files in your browser, without installing Blender. It is made with avatar projects in mind: textures, poses, and shape keys are shown.

**This is an unofficial tool. It is not affiliated with or endorsed by the Blender Foundation.**

## Features

- Open `.blend` files, including compressed ones
- Show meshes with their materials and textures (packed in the file, or added as separate images)
- Show the saved pose, and move shape keys with sliders
- Choose a bone and rotate it, to check how the weights deform the model
- Move shape keys with the same name in several meshes together, such as the face, eyes, and eyelashes
- Keep several sets of values as named candidates, and switch between them to compare
- Switch to a toon display close to lilToon, with stepped shadows and outlines
- View from the front, side, or diagonal, with an orthographic view
- Lay your own front and side drawings over the model as reference images
- Copy or save the shape key values as JSON, and load them again
- See the triangles as a wireframe over the faces, or as lines only
- Show or hide objects, back faces, bones, and the grid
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

On a phone, the model is shown above and the sliders below it. The tabs switch between adjusting, candidates, the pose, reference images, and details; tap the open tab to close the panel and see the model larger. Sliders move only when you drag sideways, by as much as your finger moves, so scrolling over them does not change the values. The other buttons, including "Help", are in "Menu".

While a file is open, going back once, for example by swiping from the edge of an Android screen by mistake, does not close the viewer. It shows a message instead, and going back again closes it. If you use the viewer after the message, the next time you go back shows it again.

### Adjusting shape keys

Shape keys with exactly the same name are moved with one slider, whose range covers the smallest minimum and the largest maximum among them. Turn off "Move keys with the same name together" to move them mesh by mesh. You can also type a value, and "↺" puts it back to the value saved in the file.

"Keep the current values" adds a candidate. Tap a candidate to switch to it; the view stays where it is. Changes are saved automatically in the selected candidate, and "Undo changes" goes back to its values when you selected it, or before the last "Reset all" or "Load". To try a variation without changing a candidate, press "Keep the current values" first. "Initial values" are never overwritten; changes from there are saved as "Unsaved".

When you open a file with the same name again, you continue from the last values. Candidates are saved in your browser for each file name, so they are not shared between devices, and clearing the site's data deletes them.

"Copy values" and "Save to file" write the values of all shape keys as JSON, including those you have not changed. "Load" reads them back, from pasted text or a file, and lists the names that the model does not have.

```json
{
  "format": "blend-shape-values",
  "version": 1,
  "file": "avatar.blend",
  "values": { "eye_size": 0.35, "cheek_width": -0.2 }
}
```

### Moving bones

Turn on "Bones" and click a bone on the model, or choose one from the list under "Pose". Drag one of the rings to rotate it, or use the sliders. The angles are added to the saved pose, around the bone's own axes. Child bones and objects attached to the bone move with it. Turn off "Bones" to see the shape without the lines and rings.

"Reset this bone" and "Reset the pose" go back to the saved pose. The pose is not saved, and it is not part of the candidates or the shape key values.

### Toon display

Choose "Toon" under "Display" to show the model with stepped shadows and outlines. You can adjust the shadows, the direction of the light, the width of the outlines, and the rim light under "Toon" in the details. Your browser remembers these settings and uses them for every file.

The shadows are made in a similar way to [lilToon](https://github.com/lilxyzw/lilToon), with two shadow colors and a tinted border. The settings you made in Unity are not in the `.blend` file, so the same colors are used for all materials, and the result is not identical to Unity. MatCap, fur, glitter, and shadows cast by one part on another, such as hair on the face, are not shown.

The light moves with the camera. Outlines are not drawn for materials that are translucent as a whole. While "Hide back faces" is on, openings such as sleeves and hems also get a thin line along the edge of the hidden faces. If the display is slow, set "Outline width" to 0.

### Reference images

Under "Reference images", choose an image for the front or for the side. The view switches to the orthographic view from that direction, and the image is laid over the model. You can adjust its opacity, size, and position, and flip it if it faces the other way. "Fit to the current view" places it again in the middle of what you see, so zoom in on the face first if the drawing shows only the face.

You can also copy an image in another app and press "Paste an image". On an iPad or iPhone, a small "Paste" button appears; tap it to continue. With a keyboard, Ctrl+V (⌘V on a Mac or iPad) does the same.

The image follows the model when you pan or zoom. It is hidden while you look from any other direction or in the perspective view; press "Front" or "Side" to bring it back. Reference images are not saved, so choose them again after you reload the page.

## Notes

- This is an early version. It has been checked with files saved by Blender 2.80 to 5.3.
- The Mirror, Armature, and Smooth by Angle modifiers are applied. Others, such as Subdivision Surface and Solidify, are not, and "Preserve Volume" and bone envelopes are ignored. Smooth by Angle uses the angles of the saved pose, so a few edges may be shaded differently from Blender after you bend a mesh a lot.
- Materials are approximated from the shader nodes, so toon shaders and complex node setups look different from Blender.
- Images in PSD, EXR, DDS, and TIFF format cannot be shown.
- Constraints on objects, curves, text, hair, collection instances, and data linked from other `.blend` files are not supported.
- When shape keys with the same name have different ranges, the same value is applied to all of them, even outside the range of some. Blender limits each key to its own range, so match the ranges there before you apply the values.
- The animation is not played. The pose at the time of saving is shown.
- Constraints and drivers are not recalculated when you rotate a bone. Bones moved by IK, for example, only follow their parents.

## Development

`js/blend.js` reads the file container, `js/mesh.js` and `js/scene.js` turn its contents into shapes and materials, and `js/view.js` draws them. `js/toon.js` has the shaders for the toon display, and `js/shading.js` its settings. `js/wire.js` has the shader for the wireframe over the faces. `js/reference.js` is the interface for reference images, and `js/pose.js` for moving bones. `js/keys.js` groups shape keys and reads and writes their values, and `js/adjust.js` and `js/candidates.js` are the interface for them.

- `python tests/compare.py <file or folder>` compares vertex positions and normals with Blender's own results. Add `--pose` to compare them after rotating the bones. It needs Node.js and the `bpy` package.
- `node tests/toon.js` checks the direction of the outlines where vertices overlap, such as seams and closed lips.
- `node tests/keys.js` checks how shape keys are grouped, and how their values are written and read.
- `python tests/sample.py sample.blend` makes a simple model for testing (needs `bpy`), and `node tests/ui.js sample.blend` operates the page with it at PC and phone sizes (needs Playwright).
- `node tests/i18n.js` checks for missing or unused translations.
- `node tests/offline.js` checks that every file the page uses is saved for offline use.

## Third-party software

- [three.js](https://github.com/mrdoob/three.js) (MIT License, [license text](vendor/three-LICENSE.txt))
- [fzstd](https://github.com/101arrowz/fzstd) (MIT License, [license text](vendor/fzstd-LICENSE.txt))

## License

The code is released under the [MIT License](LICENSE). The copies in `vendor/` are covered by their own licenses, linked above.
