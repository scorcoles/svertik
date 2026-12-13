# Halo

`type: "halo"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Halo: matter around the drawing, outside its outline, in its own Color. Its strength follows the distance to the outline: Density at the edge, none from Reach on, thinning out along Falloff (1: a straight ramp; more: sooner). Reach variation and Density variation make it uneven along the outline, each by a slow noise of its own, Scale across: reaching up to twice as far here and hardly there, denser and thinner (Seed changes where). Side › Inside puts it within the drawing instead, from the outline inwards and over the fill. Matter, in svertikGL: Turbulence bends its masses and wears it away the further out it is, in structures of several sizes (Detail: how many; Roughness: how strong the small ones), leaving the outline as it is; Evolution moves it (a formula such as scene.time * 0.3: the masses drift and the structures churn) (for pigment, put a Grain inside the Halo: Stipple makes specks, more of them where it is stronger). Streaks, in svertikGL: threads straight out from the outline, most short and a few up to twice the reach, Width across at the outline, and Lean tilts them all one way (a swirl). Offset moves where it is measured from, so it is wider on one side and thinner or gone on the other (a crescent). Several Halos on one object are layers: each measures from the drawing itself, not from the Halo before it (an Inside and an Outside, or two Outside with different settings), and Hide object goes for all of them. Filters placed inside it (Grain, Ink, Blur, Displace…) apply to the halo alone, not to the drawing; deformers placed inside it (Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Shear, Compress, Perspective) warp the halo as a picture, in svertikGL, and Hide object leaves only the halo, with the place of the drawing empty. It ends at a finite distance, unlike Glow, and leaves the drawing itself as it is, so another shape laid over it makes an eclipse. Blend: how the halo is laid on the drawing (Inside) or on the Halos before it where they meet; what is behind the object is the object's own Blend. svertikGL measures the real distance, whatever the shape; as an SVG filter it is an approximation, shorter at thin parts and corners.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `side` | enum | `"outside"` | `outside`, `inside` |  |
| `color` | color | `"#000000"` | #rrggbb |  |
| `reach` | number | `30` | min 0, max 1000, step 0.5 | unit: px |
| `density` | number | `0.8` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `falloff` | number | `2` | min 0.2, max 8, step 0.05 |  |
| `offset` | point | `[0,0]` | [x, y], px | unit: px |
| `variation` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Variation; label: Reach variation |
| `densityVariation` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Variation; label: Density variation |
| `scale` | number | `120` | min 4, max 1000, step 1 | unit: px; group: Variation |
| `seed` | seed | `1` | integer | group: Variation |
| `turbulence` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Matter |
| `detail` | number | `3` | min 1, max 5, step 0.1 | group: Matter |
| `roughness` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Matter |
| `evolution` | number | `0` | step 0.01 | group: Matter |
| `streaks` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Streaks |
| `streakWidth` | number | `12` | min 2, max 200, step 0.5 | unit: px; group: Streaks; label: Width |
| `lean` | number | `0` | min -80, max 80, step 1 | unit: °; group: Streaks |
| `hide` | boolean | `false` |  | not animatable; label: Hide object |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "halo-1",
  "type": "halo",
  "params": {
    "side": "outside",
    "color": "#000000",
    "reach": 30,
    "density": 0.8,
    "falloff": 2,
    "offset": [
      0,
      0
    ],
    "variation": 0,
    "densityVariation": 0,
    "scale": 120,
    "seed": 1,
    "turbulence": 0,
    "detail": 3,
    "roughness": 0.5,
    "evolution": 0,
    "streaks": 0,
    "streakWidth": 12,
    "lean": 0,
    "hide": false,
    "blend": "normal"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
