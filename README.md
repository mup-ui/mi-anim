# Mi-Anim

Mi-Anim is an app for animating. It is a 2D cutout animation program: you build characters out of pieces, pose them on a timeline, record voices, and export a video.

## Download

Windows builds are on the [Releases](https://github.com/mup-ui/mi-anim/releases) page. There is an installer (`Mi-Anim-Setup-x.y.z.exe`) and a portable exe that runs without installing. The builds are not code-signed, so Windows SmartScreen may show a warning; choose "More info" and "Run anyway".

## Features

- Cutout puppet animation with parenting (rigging): a part with a parent follows it
- Timeline with layers, keyframes, scenes, drag-to-move keys, and right-click menus
- Auto-key and live motion recording
- Microphone recording with effects: pitch in semitones, speed, reverb, robot, volume, plus presets
- Auto lip sync from audio, or manual mouth shapes with number keys
- Drawing editor with a fill bucket for coloring drawings
- Text tool, image import, webcam capture, background color and image
- Animatable camera (pan/zoom), separate from your editor view
- Onion skinning, undo/redo, copy/paste of part trees, autosave
- Plugins menu with built-in actions (walk cycle, blink loop, camera moves) and support for loading your own JavaScript files
- Export to WebM video or PNG frames

## Usage

- `Insert > Puppet` adds a paper doll. Click a part on the stage, drag to move, the orange ball to rotate, the blue square to scale.
- Turn on `Auto-key` (bottom left), pose, move the playhead, pose again, press Space to play.
- `Record mic` records your voice at the playhead. Click the clip in the Audio row to change its effects. Select the mouth part and use `Auto lipsync` or keys `1-5` to set mouth shapes.
- Select a part and use `Draw / edit` to draw it, with a fill bucket for coloring.
- `Insert > New drawing frame` draws a different picture for a part at the playhead.
- Scenes are tabs above the layers list. `File > Export video` renders all scenes to a WebM file.
- Work autosaves in the app. `File > Save project as...` saves a `.mianim.json` file, `File > Open project...` loads one.

## Build from source

Needs Node.js and npm.

```bash
npm install
npm start          # build and run the app
npm run dist:win   # build the Windows installer + portable exe into dist/
```

## Project layout

- `src/core` state, rendering, puppet factory, plugin API
- `src/audio` audio engine, pitch-shift worklet, lip sync analysis
- `src/ui` stage, timeline, menus, tools, panels, drawing editor
- `electron` main process
- `tests` unit tests (`node tests/run.mjs`)

## License

MIT
