# Arrange

`type: "arrange"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Moves each element (Clone copy, letter, piece…) to where its counterpart sits in another object: the first to its first, the second to its second… Each keeps its own drawing and goes from its place, turn and size to the other one's (Turn and Resize switch those off); a piece Physics or Gravity turned is turned back. Amount from 0 to 1 plays it, and on through the objects of Then, one more each 100 % (200 %: the first of them, 300 %: the next): a Clone that changes from one layout to another and another: animate it, or nest Arrange in a Stagger (one after another), a Field (a sweep) or an Each. With more elements here than there, the spare ones shrink away; with fewer, the other object's spare ones grow in at their places (not when nested).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `target` | node | `""` | id of another node | label: To |
| `then` | nodes | `[]` | array of node ids | not animatable |
| `amount` | number | `0.5` | min 0, max 9, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `turn` | boolean | `true` |  | not animatable |
| `resize` | boolean | `true` |  | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "arrange-1",
  "type": "arrange",
  "params": {
    "target": "",
    "then": [],
    "amount": 0.5,
    "turn": true,
    "resize": true
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
