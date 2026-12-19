# Bevel

`type: "bevel"` · Deformer: moves the points of the drawing. · Editor menu: **3D**.

Takes the edge off a solid (a 3D shape, Extrude, Revolve, Polyhedron), put right after it: its sharp edges and corners become Round, as a pebble's, or Flat, as a chamfer, and catch the light; Material's glass and metal gain most. Size is how round, in px: where the solid is too thin for it (a fine stroke of a letter) the edge is as wide as fits. Edges that go inwards stay sharp, and curved surfaces stay as they are; a ball, a ring or an Inflate have no edges to round. A picture or a Texture goes on over the edge, and the solid stays whole on the GPU.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `size` | number | `12` | min 0, max 400, step 0.5 | unit: px |
| `profile` | enum | `"round"` | `round`, `flat` | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "bevel-1",
  "type": "bevel",
  "params": {
    "size": 12,
    "profile": "round"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
