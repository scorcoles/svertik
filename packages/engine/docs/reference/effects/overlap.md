# Overlap

`type: "overlap"` · Deformer: moves the points of the drawing. · Editor menu: **Effect**.

Makes its object a lens: the deformers nested in it (a Transform, a Twist, a Noise…) act on what other objects have inside its outline, as it passes over them, and it stays as it is. With says which: those Below it, Above, Any or the Objects you choose. Act says how: Together, everything inside as one drawing, or Each, every element (a copy, a letter) whose centre is inside moves whole, around itself. Together measures on the lens: a scale magnifies from its centre. Softness fades them out towards the outline; 0 is a hard edge. Hide self leaves only what it does to them in sight.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `with` | enum | `"below"` | `below`, `above`, `any`, `objects` | not animatable |
| `objects` | nodes | `[]` | array of node ids | not animatable; only when `with` is `objects` |
| `softness` | number | `40` | min 0, max 500, step 1 | unit: px |
| `act` | enum | `"together"` | `together`, `each` | not animatable |
| `hide` | boolean | `false` |  | not animatable; label: Hide self |
| `amount` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "overlap-1",
  "type": "overlap",
  "params": {
    "with": "below",
    "objects": [],
    "softness": 40,
    "act": "together",
    "hide": false,
    "amount": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
