# Tilty

Status: 2027-01-02 · first sharpening with the real sensor done; the sound of version 7 was better but still sent the eyes to the screen. **Hum, voice and Training are only tested with simulated motion.**
**Next:** sharpen with Hum, the voice and Training, then check stroke count, change of side and accuracy against a known angle.

- `core.js` measuring logic (angle, mounting, zero, sides, strokes, balance, report, frame parser, simulator), no DOM
- `measure.js` the Measure page: angle gauge, level and their calibration
- `sensor.js` Web Bluetooth link with reconnect; its UUIDs are our own and the firmware must match them
- `app.js`, `index.html`, `style.css` user interface (English) · `dial.js` protractor drawing · `sound.js` tones
- `sw.js`, `manifest.webmanifest` make it installable and usable offline. **Raise `CACHE` in `sw.js` with every release**, or phones keep the old files.
- Test: `node --test` · Run: serve this folder on `localhost` or HTTPS, not from `file://`

How it decides:
- **Side:** the arrow points to the tip, so the sign of the roll tells which face is on the stone. It counts after 0.5 s between 3 and 45 degrees.
- **Balance:** seconds on target per side. Strokes are only shown, because long blades are sharpened in sections. While sharpening it only speaks up on the side that has to catch up; the report draws it on the edge.
- **Angle:** whole degrees that hold still while sharpening (`steady`), tenths only in reports and the wedge. Each knife keeps the angle set last.
- **No stones on purpose:** only the angle last used for each knife matters.
- **Sound:** it is as high as the spine. Above the home note is too steep, below it too shallow. On target there is always a quiet sign of life, so silence means the app is not following the knife. Hum runs all the time, leans a little before the edge of the tolerance, then jumps and throbs quicker the further off, up to 3 degrees beyond it. Pluck and Wood call from the wrong height to the home note. `Guide` decides when they do.
- **Voice:** "Lower 3" names direction and degrees from the target once an error has lasted 1.2 s, at most every 5 s (`Talker`).
- **Training:** 20 s of help, then 10 s without, from the fourth round on half and half (`Training`), because help that is always there can become a crutch. Without help there is only a neutral tick and no angle on the screen. Then the app says how much of it was on target; the report keeps that as "Without help". The exact seconds are our own choice, not from a study.
- **Guidance needs no stroke:** sound, colour and words also follow a knife that is only tilted on the stone. They stop below 3 and above 45 degrees, and after 6 s without any movement, because then it has been put down. Time and balance in the report still count only while stroking.
- **Mounting:** the chip's direction in the housing is not documented, so a one-time setup finds it from two poses. A third pose separates the sensor's own error from the tilt of the table.
- **Tilted stone:** if the tip points the other way after the change of side, the tilt changes its sign. The setup asks for this habit.
- **Measure, start and end:** zeroing starts the gauge, Start the level, Done ends either. The screen stays on only in between.
- **Measure, angle:** the angle between two directions of up, so it does not matter which way the sensor tilts. Turning it about the vertical is invisible to gravity.
- **Measure, calibration:** zeroing does not remove the chip's zero error once the angle gets large, so half a turn on a table finds it once (`findBias`). The firmware learns the third axis.
- **Measure, level:** lying or hanging it shows both directions, standing it shows how far off plumb the face is. Tenths, calmed over 0.3 s.
- **No readings:** firmware 1.1 sends the reason (`parseFault`) and the app shows it instead of waiting; after 2 s of silence it says so for any firmware.

`archivo.woff2` is Archivo, copyright the Archivo Project Authors, SIL Open Font License 1.1.
The motion frame layout follows the MIT-licensed AngleGenie SDK, copyright (c) 2026 Seattle Ultrasonics
(https://github.com/seattleultrasonics/AngleGenie-SDK).
