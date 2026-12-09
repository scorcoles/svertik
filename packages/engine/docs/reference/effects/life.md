# Life

`type: "life"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Effect**.

Life: a cellular automaton on the elements of a grid (Clone copies, Mosaic tiles…). Each element is a cell, alive or dead; every Interval seconds a generation goes by under the Rule (Life is Conway's B3/S23: born with 3 live neighbours, survives with 2 or 3; HighLife, Seeds, Day & Night, Maze, Coral, Life without death, 2×2; Brian's Brain and Star Wars, where a cell that dies goes through dying states first and nothing is born there meanwhile; Rule 30, 90 and 110, in one dimension: each row is the next generation of the one above, rolling up once the grid is full; or Custom: B/S, B/S/C with C states, or W and a number from 0 to 255). The effects nested in it apply to the cells alive; Fade keeps a dead one fading for that many generations. Start Center brings one cell to life in the middle (the classic start of Rule 30); Start Random fills it at Density (Species: how many kinds, Seed reshuffles); Start Targets makes the cells inside each target object start alive (at Density: 100 % fills it solid, less fills it with scattered life that keeps the shape a while), each target a species of its own, and a cell that is born takes the species most of its neighbours have, so two or more shapes compete. Wrap edges joins the borders. It leaves element.alive, element.age (generations alive), element.species and element.state (0 dead, 1 alive, 2… dying) on each element, for an Each after it (a palette by species). Time follows scene.time; the same time always gives the same generation.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `rule` | enum | `"life"` | `life`, `highlife`, `seeds`, `day-night`, `maze`, `coral`, `life-without-death`, `2x2`, `brians-brain`, `star-wars`, `rule-30`, `rule-90`, `rule-110`, `custom` | not animatable |
| `custom` | text | `"B3/S23"` |  | only when `rule` is `custom`; label: Rule text |
| `interval` | number | `0.2` | min 0.01, max 10, step 0.01 | unit: s |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time` |
| `start` | enum | `"random"` | `random`, `center`, `targets` | not animatable |
| `density` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `species` | number | `1` | min 1, max 8, step 1 | not animatable; only when `start` is `random` |
| `seed` | seed | `1` | integer |  |
| `targets` | nodes | `[]` | array of node ids | not animatable; only when `start` is `targets` |
| `wrap` | boolean | `true` |  | not animatable; label: Wrap edges |
| `fade` | number | `0` | min 0, max 50, step 1 |  |
| `amount` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "life-1",
  "type": "life",
  "params": {
    "rule": "life",
    "custom": "B3/S23",
    "interval": 0.2,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "start": "random",
    "density": 0.3,
    "species": 1,
    "seed": 1,
    "targets": [],
    "wrap": true,
    "fade": 0,
    "amount": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
