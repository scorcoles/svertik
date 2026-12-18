# Wind

`type: "wind"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Air blowing through the drawing, for the next simulation: a following Gravity, the Physics of an enclosing group (on a child, or on the group before Physics), a Rope, a Swarm or Particles. Direction and Speed (px/s) are its mean velocity. Gusts make the speed rise and drop over time, about Gust rate times per second, never blowing backwards; Turbulence bends its speed and direction from place to place, in eddies of Eddy size that travel with the wind. Steady is how much of that mean velocity pushes, and how much the eddies travel with it: at 0 the air only stirs, with its gusts and eddies, carries nothing away, and its eddies stay where they are, changing there (smoke that curls, dust that crumples in place). With Aim: Outward the air blows out of Center instead of one way, and Direction is measured from the line out of it at each place (0 away from it, 90 around it, 180 towards it): a blast, a whirl or a drain, with eddies that stay in place. Catch is how fast what it carries takes the air's speed (per second): what it moves tends to that speed instead of accelerating for ever. Fibres, outlines and ropes catch it across their surface (hardly along it), so a ribbon or a cord waves; a rigid body is dragged by the air at its centre. Rise leans the wind towards the viewer (90: straight at them) or away (below 0), for a Swarm with Depth, whose eddies push it nearer and further too and change with how near it is. Several Winds add up. Put after a Rope or a Gravity, with no other simulation after it, it blows that one all the same. Changes no geometry by itself. Deterministic: the same Seed and time give the same air, in Play and exports.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `aim` | enum | `"fixed"` | `fixed`, `outward` | not animatable |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `aim` is `outward` |
| `direction` | angle | `0` | degrees |  |
| `rise` | angle | `0` | degrees |  |
| `speed` | number | `300` | min 0, max 3000, step 1 | unit: px/s |
| `steady` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `gust` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Gusts |
| `gustRate` | number | `0.4` | min 0, max 5, step 0.05 | unit: Hz; label: Gust rate |
| `turbulence` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `scale` | number | `200` | min 1, max 4000, step 1 | unit: px; label: Eddy size |
| `catch` | number | `3` | min 0, max 30, step 0.1 | unit: 1/s |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "wind-1",
  "type": "wind",
  "params": {
    "aim": "fixed",
    "center": [
      0.5,
      0.5
    ],
    "direction": 0,
    "rise": 0,
    "speed": 300,
    "steady": 1,
    "gust": 0.4,
    "gustRate": 0.4,
    "turbulence": 0.3,
    "scale": 200,
    "catch": 3,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
