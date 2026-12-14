# Tunnel

`type: "tunnel"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Wraps the drawing around a centre: across it goes around (Width px cover Sweep degrees, clockwise, its middle at the top; Width 0: the drawing's own width) and down it goes in. Profile Tunnel takes it towards the centre ever faster, so each shape keeps its proportions: a grid of squares becomes rings of squares shrinking towards the middle, a tunnel that never reaches it; its middle row goes Radius px from the centre. Disc takes it in evenly, its top edge at Radius and its bottom edge at the centre. Drawings with the same middle and Width wrap alike whatever their size, so grids of tiles of several sizes stay nested (one Clone each, one draw each on the GPU); Shift moves the drawing down before it is wrapped (animate it to fly in: a grid that repeats every two rows, Shift looping over two rows, flies on without a jump); Turn turns it; Center places it. On the GPU in svertikGL, after a Clone too.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `profile` | enum | `"tunnel"` | `tunnel`, `disc` | not animatable |
| `radius` | number | `800` | min 1, max 4000, step 1 | unit: px |
| `sweep` | angle | `360` | degrees |  |
| `width` | number | `0` | min 0, max 20000, step 1 | unit: px |
| `shift` | number | `0` | step 1 | unit: px |
| `turn` | angle | `0` | degrees |  |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "tunnel-1",
  "type": "tunnel",
  "params": {
    "profile": "tunnel",
    "radius": 800,
    "sweep": 360,
    "width": 0,
    "shift": 0,
    "turn": 0,
    "center": [
      0.5,
      0.5
    ]
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
