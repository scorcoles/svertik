# Rope

`type: "rope"` · Deformer: moves the points of the drawing. · Editor menu: **Experimental**.

Open paths hang as ropes pinned at both ends: a Verlet chain with the drawn length, Gravity and Damping, that settles and swings; a Wind before it blows it. Slack gives each rope that much more length than it was drawn with, so a straight line has something to fall and hang with; Elastic lets it stretch under its own weight and spring back. Pinned › Start leaves the far end free (a hair, a tentacle), and Keep shape pulls every point back to where it was drawn, so with no Gravity the strands stand as drawn and sway. Pointer and Radius place a round obstacle that pushes the ropes out of its way (bind Pointer to the cursor with `scene.mouse` formulas, Space set to Scene). Time follows scene.time unless it is set; the ropes keep their state between frames, also while the lines they are made of change (Wave Lines). A Pin before it says where the paths hang from instead of Pinned, closed ones too: each stretch between one held point and the next is a rope, and a closed path held at a single point hangs whole from it, keeping its fill (Pin's Radius and Regions keep what they cover as drawn). Closed paths no Pin holds are left alone.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `time` | number | `0` | min 0, max 100000, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `gravity` | number | `1` | min 0, max 10, step 0.01 | fraction of the drawing size |
| `damping` | number | `0.8` | min 0, max 20, step 0.05 |  |
| `stiffness` | number | `14` | min 1, max 60, step 1 | not animatable |
| `segments` | number | `24` | min 4, max 120, step 1 | not animatable |
| `slack` | number | `0` | min 0, max 2, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `elastic` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `pin` | enum | `"both"` | `both`, `start` | not animatable; label: Pinned |
| `keep` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Keep shape |
| `pointer` | point | `[-2,-2]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Pointer |
| `space` | enum | `"box"` | `box`, `scene` | not animatable; group: Pointer; label: Pointer in |
| `radius` | number | `0` | min 0, max 1, step 0.005 | fraction of the drawing size; group: Pointer |
| `settle` | number | `0` | min 0, max 10, step 0.1 | unit: s; not animatable; label: Settle (s) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "rope-1",
  "type": "rope",
  "params": {
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "gravity": 1,
    "damping": 0.8,
    "stiffness": 14,
    "segments": 24,
    "slack": 0,
    "elastic": 0,
    "pin": "both",
    "keep": 0,
    "pointer": [
      -2,
      -2
    ],
    "space": "box",
    "radius": 0,
    "settle": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
