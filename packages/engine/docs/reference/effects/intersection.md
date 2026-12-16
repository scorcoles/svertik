# Intersection

`type: "intersection"` · Deformer: moves the points of the drawing. · Editor menu: **Effect**.

Puts a point on the path wherever it crosses something, and the deformers nested in it (a Transform, a Noise…) act on those points only. With says what it crosses: Any, Itself, the objects Below or Above it, or the Objects you choose. Radius 0 moves the points alone, as dragged by hand; more takes the path around them along. Act: Together, as one drawing, or Each around itself. Moves: This drawing, the Others where it crosses them (a frame passing over a text bends it and stays as it is), or Both, so the paths stay joined. Hide self leaves only what it does to them in sight.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `with` | enum | `"any"` | `any`, `itself`, `below`, `above`, `objects` | not animatable |
| `objects` | nodes | `[]` | array of node ids | not animatable; only when `with` is `objects` |
| `moves` | enum | `"this"` | `this`, `others`, `both` | not animatable; only when `with` is `any` or `below` or `above` or `objects` |
| `hide` | boolean | `false` |  | not animatable; only when `moves` is `others` or `both`; label: Hide self |
| `act` | enum | `"together"` | `together`, `each` | not animatable |
| `radius` | number | `0` | min 0, max 1000, step 1 | unit: px |
| `smooth` | boolean | `true` |  | not animatable |
| `amount` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "intersection-1",
  "type": "intersection",
  "params": {
    "with": "any",
    "objects": [],
    "moves": "this",
    "hide": false,
    "act": "together",
    "radius": 0,
    "smooth": true,
    "amount": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
