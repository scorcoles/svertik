# Separate

`type: "separate"` · Deformer: moves the points of the drawing. · Editor menu: **Repeat**.

Each separate figure of a compound path becomes an element of its own, without changing how it looks or the object itself: a logo of four pieces drawn as one Path falls as four bodies under a Gravity with Collisions after it, and Each, Color, Stagger, Explosion and the rest reach each piece. An outline keeps its holes (an O is one element; what lies inside a hole is another) and a gradient goes on across all of them. Put it before the effects that should see the pieces.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "separate-1",
  "type": "separate",
  "params": {}
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
