# Flow

`type: "flow"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Flow: a fluid that carries the Particles or the Swarm of the same stack (before or after it), simulated on the GPU (svertikGL) on a square grid of Resolution × Resolution cells centred on this drawing, Reach px out on every side (it stays put while the obstacles move or change: put this drawing in the middle of where the fluid should be). A stream of Speed comes in along Direction and goes around the Obstacles (other objects, by their real outline as they are now, hidden or moving), shedding eddies behind them: Turbulence makes it waver as it comes in, Vorticity keeps the eddies turning. Catch: how fast what it carries takes its speed. With Particles › Emitter: Object on the same obstacle, ink coming out of a letter and curling round it. With a Swarm, the copies of a Clone stream around the obstacles. With a Swarm with Depth it is a fluid in space, as deep as the Swarm flies: it goes round 3D shapes on every side and over and under flat drawings at their Position Z, and Rise leans the stream towards the viewer or away (its cells are larger than Resolution asks when there would be too many). SVG, the command line and the CPU simulations leave it out.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `obstacles` | nodes | `[]` | array of node ids | not animatable |
| `direction` | angle | `90` | degrees |  |
| `rise` | angle | `0` | degrees |  |
| `speed` | number | `120` | min 0, max 2000, step 1 | unit: px/s |
| `turbulence` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `vorticity` | number | `0.5` | min 0, max 3, step 0.01 |  |
| `catch` | number | `4` | min 0, max 30, step 0.1 | unit: 1/s |
| `reach` | number | `600` | min 0, max 4000, step 1 | unit: px; group: Grid |
| `resolution` | number | `192` | min 32, max 512, step 1 | not animatable; group: Grid |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "flow-1",
  "type": "flow",
  "params": {
    "obstacles": [],
    "direction": 90,
    "rise": 0,
    "speed": 120,
    "turbulence": 0.3,
    "vorticity": 0.5,
    "catch": 4,
    "reach": 600,
    "resolution": 192,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
