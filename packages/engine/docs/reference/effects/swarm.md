# Swarm

`type: "swarm"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Every element (Clone copy, letter, piece) travels at `speed` towards the nearest of the `goals` (other objects, wherever they are now), turning towards it little by little (`turn`) and wandering (`twitch`). With `separation` they steer away from the ones closer than that, so they make a cloud instead of piling up. `alignment` makes each one head the way its neighbours within `range` do, and `cohesion` draws it towards where they are: together they make a flock that turns as one, in waves and ribbons (starlings, fish). `arrive` slows each one down within that distance of its goal, so they fill a cloud around it instead of circling it; `clumps` lets them fly closer than `separation` in drifting patches, for denser and lighter zones. Without goals each one circles its own place. `aim: outline` sends each one to a spot of its own on the goals' outlines instead, spread evenly and on its own side (a hidden ring around an object surrounds it; a text is written), and `flow` moves those spots along the outlines; each keeps its own as the goals move. `avoid` keeps them out of other objects (a logo, each letter, each copy of a Clone) and `clearance` px away from their outlines, the harder the nearer, following those objects as they move; the ones that start inside make their own way out at `speed`. From another Swarm they keep that far from the centre of each copy. `orient` turns each element the way it travels. With `depth` they also fly nearer and further, up to that many px from the drawing's plane, larger and in front the nearer they come (`perspective`: how far the camera stands, in times the Depth); in a layer with a 3D camera, that camera goes round them. Goals are then as near as their Position Z says; a 3D shape to avoid is its real surface, which they go round on every side, and any other drawing a sheet at its Position Z that they fly over or under (all the way through, when the Depth leaves no room for the Clearance). With `aim: outline` a 3D shape is covered all over. A Wind before it in the stack, or a Flow (svertikGL), carries them besides, each taking its speed at its Catch: without goals, `speed` is then how hard each pulls back to its place and `arrive` how far it gives, so a grid waves and streams while Avoid keeps its hole still. It is a simulation: it steps on from the frame before.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `goals` | nodes | `[]` | array of node ids | not animatable |
| `speed` | number | `120` | min 0, max 2000, step 1 | unit: px/s |
| `turn` | number | `0.06` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `twitch` | angle | `12` | degrees |  |
| `separation` | number | `0` | min 0, max 500, step 1 | unit: px |
| `alignment` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `cohesion` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `range` | number | `60` | min 0, max 1000, step 1 | unit: px |
| `arrive` | number | `0` | min 0, max 2000, step 1 | unit: px |
| `clumps` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `avoid` | nodes | `[]` | array of node ids | not animatable; group: Avoid |
| `clearance` | number | `40` | min 0, max 1000, step 1 | unit: px; group: Avoid |
| `aim` | enum | `"centre"` | `centre`, `outline` | not animatable |
| `flow` | number | `0` | min -2000, max 2000, step 1 | unit: px/s |
| `depth` | number | `0` | min 0, max 3000, step 1 | unit: px; group: Depth |
| `perspective` | number | `2` | min 1.1, max 20, step 0.1 | group: Depth |
| `orient` | boolean | `true` |  | not animatable |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time` |
| `seed` | seed | `1` | integer | label: Random seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "swarm-1",
  "type": "swarm",
  "params": {
    "goals": [],
    "speed": 120,
    "turn": 0.06,
    "twitch": 12,
    "separation": 0,
    "alignment": 0,
    "cohesion": 0,
    "range": 60,
    "arrive": 0,
    "clumps": 0,
    "avoid": [],
    "clearance": 40,
    "aim": "centre",
    "flow": 0,
    "depth": 0,
    "perspective": 2,
    "orient": true,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
