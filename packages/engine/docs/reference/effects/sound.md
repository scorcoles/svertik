# Sound

`type: "sound"` · Style: changes colours or paint, not the geometry. · Editor menu: **Experimental**.

Inside an Event, plays a note each time it fires, with Tone.js: a Material (struck: Wood, Marimba, Metal, Bell, Glass; played: Pluck, Bass, Pad; noises: Paper, Click; drums: Drum, Kick, Snare, Hihat) shaped by its Character: Length stretches or shortens it, Brightness makes it duller or brighter, Echo repeats it and Reverb puts it in a room. Harder events play louder, larger elements lower (Size pitch), Pitch moves it up or down in semitones, and the note sits left or right where it happened (Pan). It plays in the editor while playing and in Play, with a mute button (browsers only allow sound after a click on the page), and goes into the MP4 export as its sound track.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `preset` | enum | `"wood"` | `wood`, `marimba`, `metal`, `bell`, `glass`, `pluck`, `bass`, `pad`, `paper`, `click`, `drum`, `kick`, `snare`, `hihat` | not animatable; label: Material |
| `patch` | text | `""` |  | not animatable; JSON only, not shown in the editor |
| `volume` | number | `0.8` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `pitch` | number | `0` | min -36, max 36, step 1 | unit: st |
| `sizePitch` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Size pitch |
| `pan` | number | `0.6` | min 0, max 1, step 0.01 |  |
| `length` | number | `1` | min 0.25, max 4, step 0.05 | unit: ×; group: Character |
| `brightness` | number | `0` | min -1, max 1, step 0.05 | shown as a percentage in the editor (0.5 is 50 %); group: Character |
| `echo` | number | `0` | min 0, max 1, step 0.05 | shown as a percentage in the editor (0.5 is 50 %); group: Character |
| `reverb` | number | `0` | min 0, max 1, step 0.05 | shown as a percentage in the editor (0.5 is 50 %); group: Character |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "event-1",
  "type": "event",
  "params": {
    "trigger": "impact",
    "threshold": 120,
    "full": 1200,
    "decay": 0.5,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  },
  "children": [
    {
      "id": "sound-1",
      "type": "sound",
      "params": {
        "preset": "wood",
        "patch": "",
        "volume": 0.8,
        "pitch": 0,
        "sizePitch": 0.5,
        "pan": 0.6,
        "length": 1,
        "brightness": 0,
        "echo": 0,
        "reverb": 0
      }
    }
  ]
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
