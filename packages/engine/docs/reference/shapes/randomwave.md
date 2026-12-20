# Random wave

Primitive · `shape: "randomwave"`.

An autonomous synthesizer-style wave source with random, sine, square, triangle and sawtooth modes. Cycles, speed, phase and amplitude shape the signal; it needs no input shape.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `900` | min 1, step 1 | unit: px; group: Generator |
| `height` | number | `360` | min 1, step 1 | unit: px; group: Generator |
| `points` | number | `90` | min 8, max 600, step 1 | group: Generator; label: Samples |
| `amplitude` | number | `0.46` | min 0, max 1, step 0.01 | group: Generator |
| `waveform` | enum | `"random"` | `random`, `sine`, `square`, `triangle`, `sawtooth` | group: Generator |
| `cycles` | number | `3` | min 0.1, max 30, step 0.1 | group: Generator |
| `speed` | number | `0.5` | min -10, max 10, step 0.01 | group: Generator |
| `phase` | angle | `0` | degrees | group: Generator |
| `direction` | enum | `"middle"` | `middle`, `bottom` | group: Generator |
| `seed` | seed | `1` | integer | group: Generator |
| `time` | number | `0` | min 0, max 3600, step 0.01 | group: Generator |
| `fps` | number | `12` | min 1, max 60, step 1 | group: Generator; label: Update rate |
| `fill` | boolean | `false` |  | not animatable; group: Style |
| `fillColor` | color | `"#d9d9d9"` | #rrggbb | group: Style; label: Fill color |

Parameters can be animated with a track `{ on: "shape", param: "<name>" }`.

## In a scene

```json
{
  "kind": "shape",
  "id": "randomwave-1",
  "name": "Random wave",
  "shape": "randomwave",
  "params": {
    "width": 900,
    "height": 360,
    "points": 90,
    "amplitude": 0.46,
    "waveform": "random",
    "cycles": 3,
    "speed": 0.5,
    "phase": 0,
    "direction": "middle",
    "seed": 1,
    "time": 0,
    "fps": 12,
    "fill": false,
    "fillColor": "#d9d9d9"
  },
  "stack": [],
  "transform": {
    "x": 0,
    "y": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
