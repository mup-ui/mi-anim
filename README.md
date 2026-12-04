# Mi-Anim

A fast cutout animation studio for making cartoon shows in a construction-paper style: paper-doll puppets you pose with keyframes or record live, microphone voices with pitch effects, automatic lip sync, an animatable camera, and one-click video export.

Made to be simple enough for a 13 year old, without dumbing down the animation tools.

## Features

- **Paper-doll puppets**: parts with parents (head follows body), pivots, and free transform. A ready-made kid puppet is one click away, and you can duplicate it for more characters.
- **Two ways to animate, both fast**:
  - Auto-key: move the playhead, pose the puppet, repeat.
  - Rec motion: press record and perform the movement with the mouse while the scene plays.
- **Voices**: record from the mic, then apply effects that never touch the original recording: pitch shift in semitones (granular, keeps duration), speed, reverb, robot ring-mod, volume. Presets: Deep, Chipmunk, Monster, Robot, Ghost, Phone.
- **Lip sync**: automatic mouth keys generated from the audio, plus manual viseme hotkeys (1-5) while you scrub. Mouths are just parts with multiple shapes, so you can draw your own.
- **Camera**: pan and zoom the stage camera, animate it with keys.
- **Backgrounds**: solid color, any image, or a webcam photo.
- **Drawing editor**: brush, eraser, shapes, eyedropper, and a tolerance-based fill bucket, so coloring a rough drawing takes seconds. Multi-shape parts for mouths and blinking eyes.
- **Export**: WebM video (with audio) in real time, or the current frame as PNG. Projects save as a single `.mianim.json` file, and the app autosaves.

## Getting the .exe

Option 1, no tools needed: open the repo's **Actions** tab, run the **Build Windows exe** workflow, then download the `Mi-Anim-exe` artifact. It contains both an installer (`Mi-Anim-Setup-x.y.z.exe`) and a portable exe that runs without installing.

Option 2, on a Windows machine with Node.js installed:

```
npm install
npm run dist:win
```

The exe ends up in `dist/`.

To run from source on any OS: `npm install`, then `npm start`.

## Project layout

```
src/core      project model, keyframes, matrix math, renderer, puppet factory
src/audio     Web Audio engine, pitch-shift worklet, recorder, lip sync analysis
src/ui        stage interaction, timeline, drawing editor, panels
electron      desktop shell
tests         core logic tests (node) and an Electron smoke test
```

The renderer is Canvas 2D with cached bitmaps and a single transform pass per part, so a full puppet scene redraws in well under a millisecond. The pitch shifter is an AudioWorklet running a dual-granular delay, which changes pitch without changing speed.

## Development

```
npm install
npm run build        # bundle src -> dist/app.js with esbuild
npm start            # run the desktop app
node tests/run.mjs   # core logic tests (keyframes, transforms, wav, lipsync, pitch worklet)
```

## Notes

- Voices are stored in the project file as WAV, so long recordings make big files.
- Autosave uses localStorage; if a project outgrows it, use Save to keep a file copy.
- Export records in real time: a 20 second scene takes 20 seconds.
