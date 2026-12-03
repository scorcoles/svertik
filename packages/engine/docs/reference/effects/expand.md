# Expand

`type: "expand"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Deform**.

Moves the outline of each filled shape outwards (positive Amount, with round corners) or inwards (negative: thinner, and parts thinner than twice the amount vanish), following its real outline, holes included. Each shape on its own; to grow several into one, Metaball. Quality sets the detail. Put it before a Clone so the copies share one result.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `12` | min -200, max 200, step 0.5 | unit: px |
| `quality` | number | `100` | min 30, max 300, step 1 | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "expand-1",
  "type": "expand",
  "params": {
    "amount": 12,
    "quality": 100
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
