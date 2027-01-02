# Tilty

Status: 2027-01-02 · first sharpening with the real sensor done; its sound only followed strokes and was rebuilt. **The new sound is only tested with simulated motion.**
**Next:** sharpen with the new sound, then check stroke count, change of side and accuracy against a known angle.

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
- **Sound:** silent within the tolerance. Outside it, each call moves the way the spine has to go and ends on the same home note: falling is lower it, rising is raise it. Up to 3 degrees beyond the tolerance the step gets bigger, louder and quicker. An error of 1 degree is answered at once, a smaller one after 0.25 s. One quiet home note confirms the way back. `Guide` in `sound.js` decides when. Four sounds and a volume to choose from.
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
