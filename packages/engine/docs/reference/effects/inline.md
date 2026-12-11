# Inline

`type: "inline"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Deform**.

Keeps only bands along the inside of each filled shape's outline: Width px wide, Lines of them Gap px apart, following its real outline (holes too). A text becomes hollow letters, or letters drawn with several inner lines; wide enough, a band reaches the middle and the shape is whole again, so animating Width fills it from the edge inwards. Nested in a Stagger, Range or Field it is hollow where the weight is full and whole where it is none: letters that fill in one after another.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `4` | min 0, max 200, step 0.5 | unit: px |
| `lines` | number | `1` | min 1, max 12, step 1 |  |
| `gap` | number | `4` | min 0, max 200, step 0.5 | unit: px |
| `quality` | number | `100` | min 30, max 300, step 1 | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "inline-1",
  "type": "inline",
  "params": {
    "width": 4,
    "lines": 1,
    "gap": 4,
    "quality": 100
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
