# Explosion

`type: "explosion"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Motion**.

Each element (a piece of Damage or Crack, a Mosaic tile, a Clone copy, a letter…) flies away from a centre: it moves out, spins and shrinks a little, each in its own way. `amount` from 0 to 1 plays the explosion. Motion: impulse launches the pieces through a following Gravity or an enclosing Physics group, preserving velocity and spin; offset keeps the direct displacement mode. Motion: inertia throws them at Start (seconds) and they fly on by themselves instead of stopping: Force is how fast they leave, in sizes of the drawing a second, Drag brakes them (0: never) and Gravity pulls them down. Aim › Vector: every element flies the way of the vector from Center to Towards (two handles on the canvas, joined by an arrow) instead of away from the centre, and as far as the vector is long times Force; Chaos still opens them out.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `motion` | enum | `"offset"` | `offset`, `inertia`, `impulse` | not animatable |
| `amount` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `motion` is `offset` or `impulse` |
| `start` | number | `0` | min 0, max 60, step 0.05 | unit: s; only when `motion` is `inertia` |
| `force` | number | `0.5` | min 0, max 10, step 0.01 | fraction of the drawing size |
| `spin` | angle | `90` | degrees |  |
| `shrink` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `chaos` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `aim` | enum | `"outward"` | `outward`, `vector` | not animatable |
| `to` | point | `[0.9,0.3]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `aim` is `vector`; label: Towards |
| `drag` | number | `0.3` | min 0, max 20, step 0.05 | only when `motion` is `inertia` |
| `gravity` | number | `0` | min -5, max 5, step 0.01 | fraction of the drawing size; only when `motion` is `inertia` |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; only when `motion` is `inertia`; label: Time (s) |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "explosion-1",
  "type": "explosion",
  "params": {
    "motion": "offset",
    "amount": 0.5,
    "start": 0,
    "force": 0.5,
    "spin": 90,
    "shrink": 0.3,
    "chaos": 0.5,
    "center": [
      0.5,
      0.5
    ],
    "aim": "outward",
    "to": [
      0.9,
      0.3
    ],
    "drag": 0.3,
    "gravity": 0,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
