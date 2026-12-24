# Reference

Every built-in effect and primitive of `@svertik/engine`, generated from their schemas. Each page lists the parameters (type, default, range) and a JSON snippet for a scene.

## Effects

### Deform

| Effect | Type | What it does |
| --- | --- | --- |
| [Transform](effects/transform.md) | `transform` | Moves, rotates and scales the whole drawing, around a pivot. |
| [Transform 3D](effects/rotate3d.md) | `rotate3d` | Moves, scales and rotates the drawing in 3D around a pivot, then projects it onto 2D with perspective. |
| [Spherize](effects/spherize.md) | `spherize` | Bulges (strength > 0) or pinches (strength < 0) what falls inside a circle. |
| [Lift](effects/lift.md) | `lift` | Raises the drawing into a relief of smooth noise and shows it tilted, as a sheet held in front of the camera and leant back. |
| [Attractor](effects/attractor.md) | `attractor` | Pulls the drawing's points towards other objects (Targets, as they are now: they may be hidden or move), or towards Center when there are none. |
| [Twist](effects/twist.md) | `twist` | A whirl: turns more the closer a point is to the center, and nothing at the edge of the radius. |
| [Bend](effects/bend.md) | `bend` | Curves the drawing like a sheet: the chosen axis becomes an arc of `angle` degrees. |
| [Taper](effects/taper.md) | `taper` | Narrows (or widens) one end: the width across the axis changes along it. |
| [Simplify](effects/simplify.md) | `simplify` | Redraws every path with fewer points: smooth curves that stay within Tolerance px of the drawing, with a corner wherever it turns more sharply than Corner angle. |
| [Gather](effects/gather.md) | `gather` | Squeezes the drawing towards one side along an axis, by an amount that changes across it: Start applies at one edge (top for axis x, left for axis y), End at the other, positive towards the left/top and negative towards the right/bottom. |
| [Compress](effects/compress.md) | `compress` | Crowds the drawing towards a center line along one axis (Strength > 0) or spreads it away from it (Strength < 0); both ends of the box stay put and the order of points is kept. |
| [Shear](effects/shear.md) | `shear` | Slants the drawing: X shifts with the height and Y with the width, around the center. |
| [Wave](effects/wave.md) | `wave` | Makes the drawing wavy: moves each point across the direction of the wave. |
| [Ripple](effects/ripple.md) | `ripple` | Concentric waves from a point, like a drop in water; they fade with the distance. |
| [Noise](effects/noise.md) | `noise` | Moves each point with smooth noise: an organic, hand-drawn look. |
| [Roughen](effects/roughen.md) | `roughen` | Fractal edges on any drawing: `organic` tears the outline (midpoint displacement, like a coastline or torn paper); `koch` turns each segment into a Koch peak, `iterations` times. |
| [Round Corners](effects/roundcorners.md) | `roundcorners` | Rounds the corners: wherever the path changes direction sharply, it cuts both segments and joins them with an arc of `radius` px (or a straight cut, `chamfer`). |
| [Blob](effects/blob.md) | `blob` | Turns every outline into a blob: a smooth closed curve with no straight sides or corners. |
| [Spikes](effects/spikes.md) | `spikes` | Regular spikes along the outline: `count` tips per path, evenly spaced, `height` px out (negative: inwards). |
| [Melt](effects/melt.md) | `melt` | The drawing drips downwards, more the lower it is; noise decides where the drops fall. |
| [Cylinder](effects/cylinder.md) | `cylinder` | Wraps the drawing around a vertical cylinder (like the label of a can). |
| [Perspective](effects/perspective.md) | `perspective` | Free perspective: each corner of the drawing goes where you drag its handle. |
| [Envelope](effects/envelope.md) | `envelope` | Envelope distortion: drag the nine points of the mesh and the drawing bends with it. |
| [Keep Bounds](effects/keepbounds.md) | `keepbounds` | Keeps the deformers nested in it inside the drawing’s box: Edges fades them out towards the outline, so it stays in place; Box stretches the result back into its box. |
| [Fold](effects/fold.md) | `fold` | The drawing as a sheet folded in pleats (a curtain, a fan), soft waves or sharp ones (Profile Sharp: an accordion): Amount is how folded it is, as how much narrower it is seen (0 flat, 50 % half as wide, 1 closed up into its Origin; negative: folded the other way, each crest a crease and each crease a crest), Perspective (crests nearer and taller, creases shorter), Folds how many creases across it (1: folded once, through the Origin), Angle which way and Phase where (animate it to make them travel). |
| [Path Wrap](effects/pathwrap.md) | `pathwrap` | Wraps the drawing along another object's path (its longest one). |
| [Morph](effects/morph.md) | `morph` | Morphs this drawing into another object's shape. |
| [Metaball](effects/metaball.md) | `metaball` | The elements melt together through a smooth union of their two nearest distance fields, keeping multiway junctions stable. |
| [Expand](effects/expand.md) | `expand` | Moves the outline of each filled shape outwards (positive Amount, with round corners) or inwards (negative: thinner, and parts thinner than twice the amount vanish), following its real outline, holes included. |
| [Inline](effects/inline.md) | `inline` | Keeps only bands along the inside of each filled shape's outline: Width px wide, Lines of them Gap px apart, following its real outline (holes too). |
| [Tunnel](effects/tunnel.md) | `tunnel` | Wraps the drawing around a centre: across it goes around (Width px cover Sweep degrees, clockwise, its middle at the top; Width 0: the drawing's own width) and down it goes in. |

### Cut

| Effect | Type | What it does |
| --- | --- | --- |
| [Trim](effects/trim.md) | `trim` | Trims paths (draws them): only the part of each path between Start and End (fractions of its length) remains, shifted by Offset; closed paths wrap around. |
| [Crack](effects/crack.md) | `crack` | Fractures filled shapes with either branching cracks from an impact or edge-to-edge slices. |
| [Radial Cut](effects/radialcut.md) | `radialcut` | Cuts filled shapes into radial sectors like slices of a cake. |
| [Partition](effects/partition.md) | `partition` | Cuts each filled shape into pieces with straight, slightly tilted cuts, one at a time: every cut splits the largest piece across its longer side, near the middle (Balance: how far from it it may fall), turned up to Tilt degrees. |
| [Damage](effects/damage.md) | `damage` | Wear: cracks coming in from the edges, chips on the edge and specks, cut as holes. |
| [Mosaic](effects/mosaic.md) | `mosaic` | Cuts the drawing into tiles on a grid of columns × rows, with a gutter and a rotated grid: rectangles, triangles, hexagons, or one shape per cell (circle, polygon, star or another object). |
| [Voronoi](effects/voronoi.md) | `voronoi` | Turns filled artwork into jittered Voronoi cells, clipped to its silhouette. |
| [Boolean](effects/boolean.md) | `boolean` | Boolean operations between elements (a group's children, a Clone's copies…): union, subtract (the front ones cut the back one), intersect or exclude. |
| [Separate](effects/separate.md) | `separate` | Each separate figure of a compound path becomes an element of its own, without changing how it looks or the object itself: a logo of four pieces drawn as one Path falls as four bodies under a Gravity with Collisions after it, and Each, Color, Stagger, Explosion and the rest reach each piece. |
| [Layers](effects/layers.md) | `layers` | Cuts the drawing into a stack of layers, one inside the other: the drawing itself at the bottom, then the part of it at least Step px in, twice that, and so on. |
| [Ribs](effects/ribs.md) | `ribs` | Cuts the drawing like a body by parallel planes, Spacing px apart along Angle: each cut a rib standing up, as the ribs of a wing. |

### Repeat

| Effect | Type | What it does |
| --- | --- | --- |
| [Echo](effects/echo.md) | `echo` | Copies of the drawing as it was earlier in the animation, Delay seconds apart (negative: as it will be), behind it or in front (Order): animate its scale, position or shape and the echoes trail it. |
| [Clone](effects/clone.md) | `clone` | Duplicates the drawing in a grid, concentric rings or a line, around the original. |
| [Particles](effects/particles.md) | `particles` | Seeded particle generator that uses the complete source object as its particle: geometry, colours and relative proportions are preserved. |
| [Mirror](effects/mirror.md) | `mirror` | Reflects the drawing on an axis at a fraction of its box. |
| [Fractal](effects/fractal.md) | `fractal` | Repeats the drawing inside itself, smaller each time (an iterated function system): Sierpinski triangle, Sierpinski carpet, a branching tree or a spiral. |
| [Dust](effects/dust.md) | `dust` | Fills the drawing with dust: grains (circles, squares or irregular specks) that gather at the edge, a generator as Clone is. |
| [Object Fill](effects/objectfill.md) | `objectfill` | Object Fill: this drawing (the container) filled with copies of other objects (Objects), each as large as fits where it goes and turned to fit best, until they cover Fill of it. |

### Draw

| Effect | Type | What it does |
| --- | --- | --- |
| [Width Profile](effects/widthprofile.md) | `widthprofile` | Turns the stroke into a filled band whose width changes along the path: constant, by the pen's pressure, by the hand's speed where it was drawn (a Pencil stroke's gesture; faster is thinner, down to Thinnest at Fast px/s), or by its direction, as a broad nib held at Nib angle (widest across it, Thinnest along it: calligraphy). |
| [Ends](effects/ends.md) | `ends` | A round dot at the ends of every open path: At chooses its end, its start or both, Size is the dot's diameter in px, and Paint takes the path's stroke colour or a Color of its own. |
| [Wave Lines](effects/wavelines.md) | `wavelines` | Turns sampled tone into horizontal vector lines. |
| [Connect](effects/connect.md) | `connect` | Joins two objects with a line that follows them: the drawing becomes the stretch from `from` to `to` (their anchors, fractions of their box), keeping its style. |
| [Network](effects/network.md) | `network` | Draws elastic links between the shapes while leaving them in place. |
| [Weave](effects/weave.md) | `weave` | At every crossing between open stroked paths, alternates which path passes over and cuts a small gap into the path underneath. |
| [String Art](effects/stringart.md) | `stringart` | Samples evenly spaced points around each closed contour and connects each point to another a fixed number of steps ahead, drawing a modular chord pattern as editable vector lines. |
| [Spider Web](effects/spiderweb.md) | `spiderweb` | Spins a spider's web inside each closed figure, every thread an open line and an element of its own. |
| [Trace](effects/trace.md) | `trace` | A trail: the drawing becomes the path another object's center followed during the last `length` seconds of the animation, keeping its style. |
| [Halftone](effects/halftone.md) | `halftone` | A halftone screen: the drawing sampled on a rotated grid where each cell becomes a mark (circle, square, diamond, line or ring) sized by the tone. |
| [Crosshatch](effects/crosshatch.md) | `crosshatch` | Pen-drawing shading with parallel lines: up to four layers of hatching (at Angle, then +90°, +45° and −45°), each drawn only where the tone is darker than its threshold, so dark areas get denser cross-hatching. |
| [Dithering](effects/dithering.md) | `dithering` | Converts sampled tone into a binary grid of vector cells. |
| [Contour](effects/contour.md) | `contour` | Draws vector isolines through equal tones in the input, like elevation lines on a map. |
| [Pixelate](effects/pixelate.md) | `pixelate` | Everything made of little squares, like pixel art: a grid of `size` px where each cell takes the colour of what is on top at its centre (stroke or fill). |

### Effect

| Effect | Type | What it does |
| --- | --- | --- |
| [Event](effects/event.md) | `event` | Applies the effects nested in it to an element when something happens to it, for Decay seconds. |
| [Sound](effects/sound.md) | `sound` | Inside an Event, plays a note each time it fires, with Tone.js: a Material (struck: Wood, Marimba, Metal, Bell, Glass; played: Pluck, Bass, Pad; noises: Paper, Click; drums: Drum, Kick, Snare, Hihat) shaped by its Character: Length stretches or shortens it, Brightness makes it duller or brighter, Echo repeats it and Reverb puts it in a room. |
| [Step](effects/step.md) | `step` | Incremental effector: applies the modifiers nested in it to each element separately, with their numbers multiplied by the element's position. |
| [Each](effects/each.md) | `each` | Applies the effects nested in it to every element separately (Clone copies, letters, tiles…), with formulas that read the element: element.index, element.count, element.row and element.column (grid), element.u and element.v (0–1 across the grid), element.distance (0 at the centre of the elements, 1 for the furthest), element.random (a fixed 0–1 number per element; Random seed varies it) element.span (grid cells it covers along each side: 2 for a packed 2×2 copy, 1 otherwise), element.ring (its ring in a radial Clone: 1 the innermost, up to Rings), element.speed, element.pressure and element.time (for a Clone along a stroke drawn with the Pencil: how fast it was drawn there in px/s, the pen's pressure 0–1, and when, in s from its start) and element.x and element.y (the centre of the element in px, in the drawing's own coordinates). |
| [Shape](effects/shapevalues.md) | `shapevalues` | Inside Each, Field, Range or Stagger, on a shape object after a Clone: rebuilds every copy with other values for the shape's own parameters, by name, usually formulas with element.* in Each (Inner = 19 * (1 - element.distance) closes the holes of a donut grid towards the edges). |
| [Intersection](effects/intersection.md) | `intersection` | Puts a point on the path wherever it crosses something, and the deformers nested in it (a Transform, a Noise…) act on those points only. |
| [Overlap](effects/overlap.md) | `overlap` | Makes its object a lens: the deformers nested in it (a Transform, a Twist, a Noise…) act on what other objects have inside its outline, as it passes over them, and it stays as it is. |
| [Keep](effects/keep.md) | `keep` | Leaves only the elements (Clone copies, letters, pieces, tiles…) where Where gives more than 0, a formula of the element: 1 - step(0.7, element.distance) cuts a grid to a disc, step(0.5, element.random) leaves about half. |
| [Sort](effects/sort.md) | `sort` | Draws the elements (Clone copies, letters, pieces…) in the order of By, a formula of the element, the highest in front (Reverse: the lowest): -element.distance puts the middle in front, element.y the lower ones. |
| [Oscillate](effects/oscillate.md) | `oscillate` | Periodic modulation of nested effects: sine, triangle, square or saw. |
| [Wiggle](effects/wiggle.md) | `wiggle` | Smooth seeded random modulation of nested effects. |
| [Pulse](effects/pulse.md) | `pulse` | Repeated pulses of nested effects, from neutral to full strength and back. |
| [Shake](effects/shake.md) | `shake` | A seeded one-shot impact that loses strength and returns exactly to neutral at Duration. |
| [Stagger](effects/stagger.md) | `stagger` | Each element makes its own transition, with its curve, a little after the previous one. |
| [Range](effects/range.md) | `range` | Selects elements, text words/lines or Clone grid rows/columns for nested effects. |
| [Field](effects/field.md) | `field` | Field selector: the nested effects act more or less on each element depending on where it is relative to a shape (ellipse, plane, box, another object or a noise). |
| [Life](effects/life.md) | `life` | Life: a cellular automaton on the elements of a grid (Clone copies, Mosaic tiles…). |
| [Random Seed](effects/randomseed.md) | `randomseed` | Gives each copy a seed of its own for the effects after it: put it after a Clone (or a Clone 3D) and before a Noise, Roughen, Crack or Chisel, and every copy is bent, roughened, broken or cut in its own way. |
| [Rigid Pieces](effects/rigidpieces.md) | `rigidpieces` | Marks each current element as a rigid piece. |

### Motion

| Effect | Type | What it does |
| --- | --- | --- |
| [Follow Path](effects/followpath.md) | `followpath` | Moves the whole object, without bending it, to a point on another object's path: `position` is the fraction of the way (0 start, 1 end; closed paths loop). |
| [Look At](effects/lookat.md) | `lookat` | Turns the object so that it faces another one (its center), around `pivot`. |
| [Swarm](effects/swarm.md) | `swarm` | Every element (Clone copy, letter, piece) travels at `speed` towards the nearest of the `goals` (other objects, wherever they are now), turning towards it little by little (`turn`) and wandering (`twitch`). |
| [Arrange](effects/arrange.md) | `arrange` | Moves each element (Clone copy, letter, piece…) to where its counterpart sits in another object: the first to its first, the second to its second… Each keeps its own drawing and goes from its place, turn and size to the other one's (Turn and Resize switch those off); a piece Physics or Gravity turned is turned back. |
| [Hop](effects/hop.md) | `hop` | Moves the elements of a grid (Clone grid copies, Mosaic tiles) to neighbouring cells, where they stay: every Interval a Share of them sets off in a random direction (Directions: straight, diagonal or all) up to Steps cells, never off the grid (Free cells only: never two in one cell), and gets there in Travel seconds along its Ease. |
| [Release](effects/release.md) | `release` | Lets the elements (Clone copies, letters, pieces, Object Fill copies…) out one after another, Rate a second from Start, in their order; those not out yet are not there for what follows. |
| [Explosion](effects/explosion.md) | `explosion` | Each element (a piece of Damage or Crack, a Mosaic tile, a Clone copy, a letter…) flies away from a centre: it moves out, spins and shrinks a little, each in its own way. |
| [Gravity](effects/gravity.md) | `gravity` | Drops each element of the drawing onto a floor: the document's bottom edge by default (inside a composition, that composition's document), or Floor Object, at Floor position in fractions of the object's box; Floor rotation is measured from the scene horizon. |
| [Soft Body](effects/softbody.md) | `softbody` | Elastic material for open fibres and closed bodies. |
| [Pin](effects/pin.md) | `pin` | Holds points of the drawing while the next simulation moves the rest: a following Gravity or Rope (the stretches between its points hang), or the Physics of an enclosing group. |
| [Wind](effects/wind.md) | `wind` | Air blowing through the drawing, for the next simulation: a following Gravity, the Physics of an enclosing group (on a child, or on the group before Physics), a Rope, a Swarm or Particles. |
| [Physics](effects/physics.md) | `physics` | A 2D dynamics simulation for the children of a group: each element is a rigid body, or elastic when it carries Soft Body. |
| [Rigid Body](effects/rigidbody.md) | `rigidbody` | How a child of a Physics group (or of an object with Gravity) starts: initial Velocity and Spin, Immovable to make it a fixed collider, and the Mass center (Auto uses the geometry's; Custom moves it with a handle, changing how the body turns and rests). |

### Style

| Effect | Type | What it does |
| --- | --- | --- |
| [Cast Shadow](effects/castshadow.md) | `castshadow` | Each element (Clone copy, letter, Layers' layer, piece) casts its own soft shadow, drawn just behind it: over the elements before it and under itself. |
| [Color](effects/color.md) | `color` | Assign or vary colour per element: `solid` assigns the selected colour to fill, stroke or both; `shift` rotates the hue and adjusts saturation and lightness; `gradient` spreads a gradient across the elements; `random` varies them at random (a grey, black or white takes any hue, the more vivid the more Variation); `palette` picks one exact colour from an editable list for each element, including each Clone copy. |
| [Tint](effects/tint.md) | `tint` | Pushes the colour towards a target colour. |
| [Paint](effects/paint.md) | `paint` | Fill and stroke: lays a colour over the fill (amount 1 replaces it) and adds or changes the stroke: width, opacity, joins, caps, dashes and paint order. |
| [Gradient](effects/gradient.md) | `gradient` | A gradient on the fill or the stroke: linear (with an angle) or radial (centre, radius and focus), with an optional middle colour (`via`) that has its own opacity, for a band denser or fainter than both ends. |
| [Image Fill](effects/imagefill.md) | `imagefill` | Fills each shape from a raster image object in the scene. |
| [Feather](effects/feather.md) | `feather` | Softens a solid fill outwards from its edge, keeping it solid inside, with vectors (no raster filter). |
| [Mask](effects/mask.md) | `mask` | Native SVG mask: the object only shows where another object lets it (`source`). |
| [Opacity](effects/opacity.md) | `opacity` | Makes the drawing transparent. |

### GL

| Effect | Type | What it does |
| --- | --- | --- |
| [Texture](effects/texture.md) | `texture` | A procedural pattern inside the fill, worked out per pixel on the GPU (svertikGL), in the colours of its list: Checker, Noise, Voronoi, Stripes, Rings, Contours (bands that follow the outline inwards, Size px apart, from the distance to it or the Inflate membrane's hills, up to a flat top after Levels; Offset moves the higher bands more, the outline still: seen from aside; for real stacked layers, Layers), Dots, Smoke, Marble, Wood, Strata (fine lines that follow the curves of a smooth relief, as in agate or layered rock: Lines is how many, Detail how much fine thread runs between them and Stretch how drawn out the curves are, along the pattern's Rotation; Size is how large each curve is), Caustics, Glitter, Bubbles, or Custom, a formula of your own (pixel.x, pixel.y, pixel.r, pixel.a in cells, pixel.t the Evolution, pixel.d how far inside the outline: 0 on it, 1 at the deepest point; noise2(x, y, z?) is smooth noise over a plane) that gives each pixel a value through the colours: bands of pixel.d follow the drawing's shape, as contour lines, and under a Relief the value is the height. |
| [Relief](effects/relief.md) | `relief` | Depth and light over what a Texture or Image Fill before it paints, worked out per pixel on the GPU (svertikGL): Voronoi cells bulge, Noise becomes hills, Checker squares are bevelled, and a picture’s brightness is its height. |
| [Flow](effects/flow.md) | `flow` | Flow: a fluid that carries the Particles or the Swarm of the same stack (before or after it), simulated on the GPU (svertikGL) on a square grid of Resolution × Resolution cells centred on this drawing, Reach px out on every side (it stays put while the obstacles move or change: put this drawing in the middle of where the fluid should be). |
| [Marble](effects/marble.md) | `marble` | Marble: the fill becomes inks of Colors in a liquid held inside the outline, simulated on the GPU (svertikGL) from frame to frame: slow eddies stir it (Speed, Eddy size, Change, Vorticity), Drops of the inks fall in and spread, Detail darkens the threads where inks meet and Shine lights it as wet. |
| [Sand](effects/sand.md) | `sand` | Sand: sand poured from Drop height px above the drawing fills it up, worked out on the GPU (svertikGL) from frame to frame: the grains fall at Fall speed through everything and settle inside the drawing, on its bottom edges or on the sand already there, in all its parts at once, sliding off each other until it is full; then they fall past it and are lost. |
| [Edges](effects/edges.md) | `edges` | Edges: only the lines where the picture changes, over nothing: a photo, a Marble, a Texture or a gradient becomes threads of light. |
| [Neon](effects/neon.md) | `neon` | Neon: turns what is painted before it (a Texture, an Image Fill, a gradient, a Marble, a whole group) into a glass ball of light. |
| [Pixel Sorting](effects/pixelsorting.md) | `pixelsorting` | Sorts runs of pixels along Direction by brightness or a channel. |
| [Cloth](effects/cloth.md) | `cloth` | The whole drawing (a text, a picture, a group) printed on a sheet of cloth that hangs, folds and waves in depth, simulated and lit on the GPU (svertikGL; SVG keeps the drawing). |
| [Feedback](effects/feedback.md) | `feedback` | The picture keeps its history: each frame what was there before is turned (Turn, degrees a second), grown (Zoom, how much larger a second) and moved (Drift, px a second) about Center (a point of the document), and fades (Persistence: seconds to half), with the drawing as it is now over it. |

### 3D

| Effect | Type | What it does |
| --- | --- | --- |
| [Bevel](effects/bevel.md) | `bevel` | Takes the edge off a solid (a 3D shape, Extrude, Revolve, Polyhedron), put right after it: its sharp edges and corners become Round, as a pebble's, or Flat, as a chamfer, and catch the light; Material's glass and metal gain most. |
| [Chisel](effects/chisel.md) | `chisel` | Strikes a 3D solid flat here and there, as a stone is dressed: each of its Cuts takes off what stands out of a plane, Depth (a fraction of the solid) at most, all round it. |
| [Material](effects/material.md) | `material` | What a solid is made of (a 3D shape, Extrude, Revolve, Inflate, Polyhedron, or Clone 3D of one), worked out per pixel on the GPU (svertikGL), in the document's light and over its own colour, a Texture, an Image Fill or a Marble. |
| [Extrude](effects/extrude.md) | `extrude` | Pushes the drawing back Depth px into a solid and shows it turned in 3D (Rotate X, Rotate Y, Rotate Z about Pivot, with Perspective). |
| [Revolve](effects/revolve.md) | `revolve` | Turns the drawing about an axis into a solid, as on a lathe: a half circle beside the axis makes a ball, a circle away from it a ring, a slanted line a cone. |
| [Inflate](effects/inflate.md) | `inflate` | Blows the filled drawing up into a solid: two sheets sewn together along its outline (holes too) with air between them, higher where the drawing is wide, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). |
| [Polyhedron](effects/polyhedron.md) | `polyhedron` | Puts a regular solid in place of the drawing: Solid tetrahedron, cube, octahedron, dodecahedron or icosahedron, as large as fits the drawing's box and in its paint, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). |
| [Mesh](effects/mesh.md) | `mesh` | The 3D model that an object of shape Model carries (made from a GLB file: drop it on the editor, or svertik model on the command line), with its own colours and pictures, or all in one colour (Colors: one). |
| [Clone 3D](effects/clone3d.md) | `clone3d` | Copies of the drawing placed in space and seen with one camera: Grid (Columns × Rows × Layers, Spacing X, Y and Z in sizes of the drawing; Direction, the side its columns and rows grow towards, the drawing staying put; Lattice, how they are laid: Square, Brick, Hexagon or Triangle, tiles with no gaps between them at Spacing 1; Fill keeps a share of the cells, at random or growing from the side Fill angle says), Line (Count, each Offset further), Radial (Count round an Axis, Radius in sizes, Phase turns the ring; Rings one round another, Ring spacing apart, each with Per ring copies more, or a Count that reads this.ring) Sphere (Count spread evenly over a sphere of Radius, Phase turns it) or Spiral (Count round an Axis from Radius out, each Angle further round and Step further out than the one before, Even by the square root of its number or Linear by Step a turn, and Rise further along the axis: a sunflower's disc, a helix with Step 0, a cone or a shell with both), or on another Object, in the drawing's plane: along its outline (Contour), on its Vertices or Inside it, at random or one Per piece, fitted if asked; in Radial, Sphere and Spiral, Align: None, Face (each turned with the ring, or facing out) or Point (each pointing out from the middle with its top, or along itself if it is a line lying flat, its foot at Radius: strands, spikes; Radius 0: rays out of the middle); on an outline, Face turns each with it and Point stands each on it by its foot. |

### Glitch

| Effect | Type | What it does |
| --- | --- | --- |
| [Slices](effects/slices.md) | `slices` | Glitch: horizontal bands of the drawing shifted sideways, each one an element. |
| [Blocks](effects/blocks.md) | `blocks` | Glitch: broken video compression. |
| [Scanlines](effects/scanlines.md) | `scanlines` | Glitch: thin lines cut out of the drawing, at Angle. |
| [Streaks](effects/streaks.md) | `streaks` | Glitch: pixel drag. |
| [RGB Split](effects/rgbsplit.md) | `rgbsplit` | Glitch: a filter that splits the picture into its red, green and blue channels: red shifted Distance one way along Angle, blue the other, green in place, added back (on a Light background, the CMY plates multiplied). |

### Filters

| Effect | Type | What it does |
| --- | --- | --- |
| [Shadow](effects/shadow.md) | `shadow` | Drop shadow: a blurred, shifted copy behind the drawing, in one colour. |
| [Inner Shadow](effects/innershadow.md) | `innershadow` | Inner shadow: a blurred, shifted shadow cast inwards from the edges, only inside the drawing. |
| [Blur](effects/blur.md) | `blur` | Blur in both directions or only one (motion blur: horizontal, vertical, or Angle, a line at any angle that turns with the object), on the whole drawing or only in an area. |
| [Glow](effects/glow.md) | `glow` | A coloured halo around the drawing, behind it. |
| [Halo](effects/halo.md) | `halo` | Halo: matter around the drawing, outside its outline, in its own Color. |
| [Grain](effects/grain.md) | `grain` | Grain over the drawing. |
| [Ink](effects/ink.md) | `ink` | Ink: the drawing as printed or painted by hand, uneven. |
| [Displace](effects/displace.md) | `displace` | The edges tremble or ripple with organic noise. |
| [Glass](effects/glass.md) | `glass` | Fluted (reeded) glass in front of the drawing: ribs Rib width px wide, tilted by Angle, each one a lens. |
| [Scrape](effects/scrape.md) | `scrape` | Stretches a line of pixels through Center in the direction of Angle. |
| [Emboss](effects/emboss.md) | `emboss` | Relief: light and shade on the edges, as if the drawing had volume. |
| [Thicken](effects/thicken.md) | `thicken` | Makes the drawing thicker (or thinner with a negative amount), or adds a coloured outline around it like a sticker (`outline`). |
| [Tone](effects/tone.md) | `tone` | Tone: posterize (few levels per channel, like a poster), duotone (shadows in one colour and lights in another) or invert the colours. |
| [Brightness](effects/brightness.md) | `brightness` | Lighter or darker picture: every channel multiplied (negative darkens). |
| [Contrast](effects/contrast.md) | `contrast` | More or less difference between light and dark, about mid grey. |
| [Levels](effects/levels.md) | `levels` | Stretches the tones: Black point becomes black and White point white, the rest spread between them. |
| [Shadows](effects/shadows.md) | `shadows` | Lifts the dark tones (negative sinks them), leaving black, white and the mid tones almost as they are. |
| [Highlights](effects/highlights.md) | `highlights` | Brings the light tones down (positive brightens them), leaving the shadows. |
| [Gamma](effects/gamma.md) | `gamma` | Bends the tones: above 1 lighter mid tones, below 1 darker; black and white stay. |
| [Fade](effects/fade.md) | `fade` | Lifts the blacks towards grey: a matte, faded print. |
| [Saturation](effects/saturation.md) | `saturation` | More or less colour: −100 % is grey, positive makes colours more vivid. |
| [Vibrance](effects/vibrance.md) | `vibrance` | Saturates the dull colours more than the vivid ones, so skin doesn't overdo it. |
| [Hue](effects/hue.md) | `hue` | Turns every colour around the colour wheel by Angle. |
| [Temperature](effects/temperature.md) | `temperature` | Warmer (more red, less blue) or cooler. |
| [Tint balance](effects/tintbalance.md) | `tintbalance` | Magenta (positive) or green: Temperature's partner in a white balance. |
| [Sepia](effects/sepia.md) | `sepia` | Brownish old-photo tones, by Amount. |
| [Colorize](effects/colorize.md) | `colorize` | The picture in one Color, each pixel as light as it was; Amount is how much of the way. |
| [Invert](effects/invert.md) | `invert` | A negative of the picture, by Amount (50 % is flat grey). |
| [Posterize](effects/posterize.md) | `posterize` | Few tones: each channel cut into Levels steps. |
| [Threshold](effects/threshold.md) | `threshold` | Black and white only: white where the pixel is lighter than Level. |

### Experimental

| Effect | Type | What it does |
| --- | --- | --- |
| [Bones](effects/bones.md) | `bones` | A chain of 2 to 6 bones from Start to End, each with its own length (relative to the others). |
| [Rope](effects/rope.md) | `rope` | Open paths hang as ropes pinned at both ends: a Verlet chain with the drawn length, Gravity and Damping, that settles and swings; a Wind before it blows it. |
| [Spirograph](effects/spirograph.md) | `spirograph` | Draws a closed rolling-gear curve inside the input bounds. |
| [Reaction](effects/reaction.md) | `reaction` | A reaction-diffusion pattern (Turing's labyrinths, spots, holes, coral) grown over the drawing: its stripes Spacing apart where the drawing is dark and Dense times that where it is light, so the drawing's brightness is the map and the pattern what is seen (a white text on black: a word written in finer stripes). |

## Primitives

| Primitive | Shape | What it is |
| --- | --- | --- |
| [Rectangle](shapes/rectangle.md) | `rectangle` | A rectangle, with optional rounded corners. |
| [Ellipse](shapes/ellipse.md) | `ellipse` | An ellipse (a circle when width and height match). |
| [Donut](shapes/donut.md) | `donut` | A ring: a circle of radius Outer with a round hole of radius Inner, both exact curves. |
| [Polygon](shapes/polygon.md) | `polygon` | A regular polygon with any number of sides. |
| [Star](shapes/star.md) | `star` | A star with any number of points and an inner radius (2 points make a needle or a diamond). |
| [Cross](shapes/cross.md) | `cross` | A filled plus sign: Size controls the overall extent and Width the thickness of its arms, clamped to Size. |
| [Arrow](shapes/arrow.md) | `arrow` | A continuous arrow outline with independent Start head and End head selectors: none, triangular, V, square or round. |
| [Line](shapes/line.md) | `line` | A straight line, by length and angle. |
| [Spiral](shapes/spiral.md) | `spiral` | An Archimedean spiral, by radius and number of turns. |
| [Text](shapes/text.md) | `text` | Text turned into outlines, one piece per letter (so Step, Stagger and Range can treat letters, words and lines separately). |
| [Path](shapes/path.md) | `path` | An editable source path with open or closed cubic Bézier contours. |
| [Pawn](shapes/pawn.md) | `pawn` | A chess pawn: svertik's test shape, with curves and straight parts. |

### Generators

| Primitive | Shape | What it is |
| --- | --- | --- |
| [Random wave](shapes/randomwave.md) | `randomwave` | An autonomous synthesizer-style wave source with random, sine, square, triangle and sawtooth modes. |
| [Random bars](shapes/randombars.md) | `randombars` | An autonomous seeded signal drawn as vertical bars extending from a horizontal centreline. |

### 3D primitives

| Primitive | Shape | What it is |
| --- | --- | --- |
| [Sphere](shapes/sphere.md) | `sphere` | A ball of Radius px, seen turned in 3D (Rotate X, Y, Z, Perspective) and lit by the document's light (Shade: how much the light changes it); Segments is how smooth it is. |
| [Cube](shapes/cube.md) | `cube` | A cube of Size px a side, seen turned in 3D (Rotate X, Y, Z, Perspective) and lit by the document's light (Shade). |
| [Cylinder](shapes/cylinder3d.md) | `cylinder3d` | A cylinder of Radius and Height px, seen turned in 3D and lit by the document's light; Segments is how smooth its round side is. |
| [Cone](shapes/cone.md) | `cone` | A cone of Radius (its base) and Height px, seen turned in 3D and lit by the document's light; Segments is how smooth its round side is. |
| [Torus](shapes/torus.md) | `torus` | A ring: a tube of Tube px round a circle of Radius px, seen turned in 3D and lit by the document's light; Segments is how smooth it is. |
| [Prism](shapes/prism.md) | `prism` | An upright prism of Sides faces round, Radius px across to its edges and Height px tall, seen turned in 3D and lit by the document's light. |
| [Pyramid](shapes/pyramid.md) | `pyramid` | A pyramid on a base of Sides sides, Radius px to its corners and Height px tall, seen turned in 3D and lit by the document's light. |
| [Platonic solid](shapes/platonic.md) | `platonic` | A regular solid (Solid: tetrahedron, cube, octahedron, dodecahedron or icosahedron) of Radius px, seen turned in 3D and lit by the document's light, each face an element. |
| [Model](shapes/model.md) | `model` | A 3D model from a GLB file (dropped on the editor, or `svertik model file.glb`), kept in the object: Size px is its longest side, Colors Model keeps its own colours and pictures and One paints it in the fill colour. |
| [Light](shapes/light.md) | `light` | A light: it draws nothing, and lights the 3D solids of its layer from where it is, its Position and its Position Z towards the viewer (behind them, it shines through glass). |
