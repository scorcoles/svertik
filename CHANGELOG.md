# Changelog

svertik is alpha software. Save project files regularly.

## Unreleased

### Added
- Lights: Utils › Light puts a light in the active layer that lights its 3D solids, with its Intensity, Range, Color and Position Z. Up to eight at once, each with keys and formulas; from behind, they shine through glass. With WebGPU.
- The document light has an Intensity: turn it down for a scene lit only by its own lights.

### Changed
- The canvas, Play and the web player paint only with the GPU, and need a browser with WebGPU: without it they show a notice instead of the drawing. The GL / SVG choice in the debug panel, `?renderer=` and the player's `renderer` option are gone. Importing and exporting SVG are as they were.
- The web player's Wire view is painted by the GPU too.
- The onion skin is painted by the GPU, as outlines over the drawing: blue before the playhead, green after it. It now shows in documents with a background too.

### Removed
- The Lottie export, and `toLottie` from the engine.

## 0.0.91

### Added
- Noise › Layers works on flat drawings too: finer noise over the first, for torn paper, coastlines or ink. Still one draw on copies.
- Displace › Evolution makes its noise change smoothly in its place: heat, water, smoke. It loops at every whole number.

## 0.0.90

### Fixed
- Resizing several selected objects, centring one and placing one in the document no longer freeze the editor in scenes with simulations: only what they need is measured.

## 0.0.89

### Added
- Clone 3D › Flat keeps the copies in the drawing's own plane, seen straight on and spaced as Clone's are. Gravity after it piles them up in that plane, without going over one another.
- Clone 3D's Grid takes Direction and Lattice (brick, hexagon, triangle), as Clone's, and Flat grids a fixed Cell in px. Up to 256 columns and rows, and Count up to 4096.
- Clone 3D's copies may each have a size of their own: Scale min and max, Position jitter and Pivot, and in a Line Scale step, Rotate step and Even gaps. They fall as large as they are with Gravity, still one draw.
- Clone 3D's Radial takes Rings, Ring spacing and Per ring, and its Grid Fill and (Flat) Pack large copies, as Clone's. element.ring reads each copy's ring.
- An object's Position, Stretch and Pivot have ƒx for X and for Y. Moving an object on the canvas leaves the axis a formula holds as it is.
- With a 3D camera selected, the canvas shows a floor in its perspective, behind the drawing and where Gravity's solids land, and its horizon, or an arrow at the edge towards it when it is out of sight.
- With a 3D camera in the scene, the canvas can look from the front, from above or from either side, to place objects in depth: dragging, the arrow keys, align and distribute move them along the axes seen. The scene keeps its camera.
- Play has a button that restarts the scene: from zero, without the copies, clicks and pushes made in it.
- Random Seed: after a Clone or a Clone 3D, each copy takes the Noise, Roughen, Crack, Chisel… that follow in its own way. Variants is how many different ones there are.
- Clone 3D › Object places its copies on another object: along its outline, on its vertices, inside it or one per piece, as Clone's; solids too.

### Improved
- svertikGL: Gravity › Towards a 3D solid pulls solids to its real surface, all round a torus's tube, instead of to a ball as wide as it; and 3D solids among its Solids are in the way of what falls in space.
- Color on 3D solids leaves them whole on the GPU: each copy of a Clone 3D, each piece of a Crack or each face of a solid in its own colour, thousands at once, alone or inside Each, Step, Range, Field or Stagger. A Material, Gravity, Twist or another Clone 3D after it keeps the colours, and the colours of a solid's faces no longer change as it turns.
- Clone 3D of a flat drawing is one draw on the GPU, strokes included: thousands of copies that turn, each in its own colour. Before, each copy was worked out on its own.
- Gravity after a Clone 3D of a flat drawing lets its copies fall and tumble in 3D, as sheets of card.

### Fixed
- Color and other effects added with a Clone 3D selected on a 3D solid go after it, where they work, instead of inside it, where they did nothing.
- In the stack, ⇧ + click selects every object from the one picked before to this one; ⌘ + click adds or removes one.
- Preset thumbnails no longer freeze the editor: solids are painted whole by the GPU, copies (Clone 3D's too) are kept to a few, they are drawn one at a time, and slow ones stay still when hovered.
- Transform 3D has X and Y beside its Z (now together under Position) and a Scale, on flat drawings, solids and a Clone 3D's copies, in formulas and inside an Each, Range or Field too.
- Gravity (Towards and Solids) and Swarm (Avoid) keep to the surface of a solid's copies of different sizes; before, they stopped short of the larger ones.
- Gravity on a solid's copies stays on the GPU, and keeps its Towards, with a Transform 3D after it, and after a Step, Stagger, Range, Each, Transform… under a 3D camera.
- A Transform 3D after a Random Instance's solids that fall turns them together and leaves them on the GPU, instead of joining them into one.
- Color › Random colours grey, black and white drawings too, each element in a hue of its own; before, they stayed grey.
- The X field of a pair shows its whole border while it is being edited.
- svertikGL: effects after a 3D solid no longer take it apart into faces: they move, copy and colour it whole, and the editor doesn't freeze (an empty Stagger or Step after a chiselled Clone 3D took seconds a frame).
- svertikGL: the pieces of a Crack fall on the GPU in a layer with a 3D camera too.
- Gravity in a layer with a 3D camera drops solids straight down onto a level floor, however they are turned.
- Gravity in 3D with Walls: copies that start above the ceiling, or in it, no longer shoot down faster than the rest.
- Gravity in 3D: long prisms and cylinders no longer collide as balls as wide as they are long.
- Gravity in 3D keeps its floor in the picture when the view has turned more than halfway round.

## 0.0.88

### Improved
- Morph nested in a Stagger, Field, Range or Each takes each element to its own counterpart instead of the whole target: a word turns into another letter by letter.

### Fixed
- The command line downloads the fonts a scene's texts use from Fontsource, as the editor does, and warns when it can't: they were drawn in Commit Mono without a word.
- svertikGL: an object whose Clone is one draw is no longer hidden by an object behind it whose shapes are drawn one by one (a Clone with Round Corners, say).

## 0.0.87

### Improved
- Crack on 3D solids no longer stops the animation: what moves in a Noise, Twist… before it bends the pieces instead of cutting the solid again, the pieces share one solid's triangles (a Noise after or before it starts several times sooner), and one whose Growth begins at 0 is cut when the scene starts, not when it opens.

## 0.0.86

### Added
- Relief on 3D solids: the height of their Texture, Image Fill or Marble leans their light at each pixel, for pores, cracks and grain with no more triangles.
- Texture › Through, on 3D solids: the pattern in space, the surface a cut through it, as marble or wood, with no pinch at a ball's poles nor seams. A Custom formula reads `pixel.z` too.
- Crack on 3D solids: it breaks them into solid pieces with insides of their own, that open, fly apart or fall with a Gravity.
- Effects of Cut, GL and 3D have their family's colour in the stack and the command line, as the others.
- Wave and Ripple on 3D solids: they sway whole along an Axis, or rise and fall in rings round it.
- Texture › Per copy on the copies of a Clone 3D of solids: each its own vein, still one draw.
- Small solids with Noise, Chisel, Twist… are cut into fewer triangles, none much smaller than a few pixels: a grid of textured stones plays at 60 fps instead of 18.

## 0.0.85

### Added
- Bend on 3D solids: curves them whole along an Axis, up to a horseshoe or a ring, their ends towards any Direction.
- Taper on 3D solids: narrows them all round along an Axis, to a point at 100 %.
- Spherize on 3D solids: swells them towards a ball, or pinches them away from it.

### Fixed
- The edges of a Chisel stay clean when a Twist comes after it.

## 0.0.84

### Added
- Noise on 3D solids: it moves their surface in space, lit as it is then, and they stay one solid on the GPU, so animating its Evolution, Amount or Seed is nearly free. Layers adds finer noise over it: stones, clay, dented metal. Scenes with a Noise after a solid look different.
- Chisel (3D menu): strikes a solid flat here and there, as a stone is dressed. Cuts (animate it to hew blow by blow), Depth and Seed. With a Noise before it and a finer one after, a rock.
- Twist on 3D solids: wrings them along an Axis, as a rag or a barley-sugar column, instead of whirling their picture.
- `svertik open scene.json` in the terminal: plays a scene (JSON, SVG or a svertikJS script) in the browser, or opens it in the editor with `--edit`, starting the local server if it isn't running.
- Buttons at the right end of the status bar show and hide the grid, the rulers, the smart guides, the presets and the Layers panel.

### Fixed
- Smart guides no longer snap to hidden objects, nor to those of a hidden layer.
- The notice for small screens covers the whole editor when its window is made narrow, and its button works then too.
- Each's Where on the GPU: the elements it leaves out stay as they are (every copy took the nested effects when the Each was the last effect).

## 0.0.83

### Changed
- Gravity on the GPU sends each frame's work at once: lighter for the page and for phones.
- Editing a scene whose Gravity runs on the GPU, far from its start: the fall catches up over several frames instead of holding the page, and keeps its shaders while the number of copies stays the same.
- Clone 3D's Radius goes up to 60.
- Bake is not offered for solids that fall in 3D: it had nothing to keep.

### Fixed
- Selecting a Gravity on thousands of solids no longer hangs the editor.
- Selecting an effect with a value beyond its slider's range no longer changes that value.

## 0.0.82

### Added
- Gravity › Towards: a solid's copies, or a Clone's flat ones, fall to an object from every side instead of down, pile up round it and follow it as it moves (svertikGL).

### Changed
- What falls on the GPU is drawn between the simulation's steps: it moves evenly at any screen's rate.
- Large Clone 3D under a 3D camera take the engine far less time per frame.

### Fixed
- A Material, Texture, Opacity or Bevel after a Gravity on solids keeps the fall on the GPU.

## 0.0.81

### Added
- Gravity in 3D: solids (3D shapes, Extrude, Revolve, Polyhedron) and the copies of a Clone 3D fall, tumble in depth and pile up in a room, which the editor draws.
- Random Instance with Clone 3D: each copy one of its targets, solids staying solids.
- Marble inside an Each after a Clone 3D: a liquid of its own on each copy.

### Changed
- Gravity is simulated by the GPU for solids and for the copies of a Clone of flat shapes, of a group or of a Random Instance, its Solids included, moving or not. Bake, Wind, Event, open lines, loose objects and letters stay with the engine.
- A 3D camera's Perspective is shown as a lens, in mm; Clone 3D's spacing is one linked X/Y/Z value.
- With layers, the stack's header shows the active layer's name.
- Copy for AI agent: with an empty request, the agent is told to do what the scene's notes ask for.

### Fixed
- Copies drawn into one another ease apart as they fall on the GPU, instead of never colliding.
- Rest after: bodies at rest wake when the pull changes.
- A Noise before a Texture or a Relief moves the shape.

## 0.0.80

### Added
- Color › Image: each element (a Clone copy, a letter, a piece) takes the colour another object paints under its centre: a picture, a drawing, a text or a gradient, hidden or moving. A grid of dots over a hidden illustration redraws it in its copies, in one draw on the GPU; copies that stay put over a picture that stays the same aren't read again.
- Spiral, in Clone and Clone 3D: copies each an Angle further round and further out. Even growth spreads them over a disc (the golden angle, by default: a sunflower's seeds); Linear winds them into arms. In Clone 3D the spiral goes round an axis and Rise lifts it along it: helices, cones, shells.

### Changed
- Clone's Count goes up to 2048 copies.

## 0.0.79

### Added
- svertik on npm: `svertik`, the player (also from jsDelivr: a scene on any page with one script), `@svertik/engine`, to render and validate scenes in Node.js or the browser, and `@svertik/js`, svertikJS. They ship as JavaScript with their types, the engine with its kernels.
- The reference has pages for the 3D primitives and the generators.

### Changed
- Cast Shadow is painted by the GPU: its shadows are placed copies of one outline, in one draw.
- The editor's favicon is `s_`.

### Removed
- The demos, from the editor and the repository.

## 0.0.78

### Added
- Image Fill on solids (3D shapes, Extrude, Revolve, Inflate, Polyhedron): the picture wraps the surface and turns with it, and the solid stays whole on the GPU, with Material (a label on glass, a photo in chrome; its new Picture says how much it covers the glass), Clone 3D and the 3D camera.
- Bevel (3D menu): the sharp edges and corners of a solid (3D shapes, Extrude with letters and holes, Revolve, Polyhedron) made round or cut flat, as wide as fits where it is thin. Pictures and Textures go on over the edge, and the solid stays whole on the GPU. Presets: Soft edge, Pebble, Chamfer.
- 3D models: drop a GLB on the editor, open it, or use Model in the 3D primitives. It comes in with its materials' colours and pictures as one more solid, so Material, Image Fill, Texture, Clone 3D and a 3D camera work on it, whole on the GPU. Heavy ones are made lighter (60,000 triangles). `svertik model file.glb` makes a project of one.

### Changed
- The Bevel filter (light and shade on the edges of a flat drawing) is now Emboss (`emboss`).
- Extrude and Revolve give large curves more sides: a big ring looks round.

## 0.0.77

### Added
- Material (3D menu, on the GPU): what a solid is made of. Glass that bends what is behind it as a lens does, with dispersion, tint and frost; metal, pearl and the studio they mirror. Presets: Crystal, Frosted, Chrome, Pearl.
- Inflate (3D menu): a filled drawing, a logo or a text, swells into a solid, two sheets sewn along its outline with air inside. Amount, Back, Roundness and Detail; Texture, Marble, Clone 3D and the 3D camera work on it.
- Marble on solids (3D shapes, Extrude, Revolve, Polyhedron): one liquid runs over the whole surface, lit as the solid is, round balls and rings with no seam, under a 3D camera and its Aperture, and on Clone 3D's copies.

### Changed
- A Texture on a solid leaves it a solid: Clone 3D and the 3D camera work after it, it cuts the solids it crosses pixel by pixel, and its faces are painted together, several times faster.
- Solids (3D shapes, Extrude, Revolve, Polyhedron, Inflate and their Clone 3D) are turned and lit by the GPU, at each pixel: one that turns, or a 3D camera that goes round, takes about a millisecond where it took tens. A solid that goes through a flat drawing is cut cleanly by it.
- A translucent or blended solid, or one with an Opacity after it, stays whole on the GPU: lowering its opacity costs nothing, where it took each face apart every frame.
- Play's buttons are their icon alone, with no frame or background, in black or white, whichever shows over the scene; they stand out under the pointer.
- Swarm goes round solids (Avoid, with Depth) some twenty times faster: how far their surface is is worked out once for each solid, finer than before, and goes with it as it turns, moves or is copied by Clone 3D (64 of them at most).
- Swarm takes up to 32 goals on the GPU (8 before). With Aim › Outline each element keeps its own spot while the goals move and goes with them, and placing them costs a fraction of what it did.
- Depth of field (the camera's Aperture) looks only as far as something blurred reaches, so the sharp parts cost next to nothing: a scene of 60,000 particles round a solid went from 20 to 60 frames a second.

## 0.0.76

### Added
- Clone 3D (3D menu): copies placed in space and seen with one camera, in a grid (columns, rows, layers), a ring round an axis or a line. After a solid it copies the solid with its faces sorted together; a flat drawing becomes cards in space. Each copy is an element.
- 3D shapes show colour axis arrows on the canvas that change their sizes, and Alt/Option + drag on the shape or its handles turns it.

### Changed
- A selected 3D shape shows its own handles instead of the 2D frame, and keeps its rings while one of its effects without rings is selected.
- 3D shapes stand at their position (the axis, not the profile's box).

## 0.0.75

### Changed
- 3D solids turn about their own upright axis first and lean towards the viewer after it, so they stand straight; round ones stand upright by default, and Prism is built as Pyramid is, upright.
- Round faces of Extrude and Revolve are shaded smoothly (a crease over 40° stays sharp), in SVG and on the GPU alike.

### Added
- A 3D shape selected with no effect shows its rotation rings in the canvas corner.

## 0.0.74

### Added
- Document light (Document › Lighting, off by default): one light for everything with relief. Lift, Fold and Relief take it instead of their own, and adding one of them turns it on (a notice takes you to it). Switched off, it keeps its values.
- 3D, behind svertik → View: Extrude (a drawing pushed back into a solid), Revolve (a profile turned about an axis) and Polyhedron (the five Platonic solids) in a 3D menu, and a column of 3D primitives beside the tools (Sphere, Cube, Cylinder, Cone, Torus, Prism, Pyramid, Platonic solid) that are shapes of their own, their stack left free. Faces lit by the document light, each one an element; a Texture lies on them in perspective. Rings in the canvas corner turn them, and a handle sets Extrude's depth.
- Lift and Attractor deformers; Field › Contain › Points.
- A double click on an angle dial puts it back to 0°.
- The effect menus say at their foot what the effect pointed at does (with Show info on, in svertik → View).
- Keep nested in a Range, Field or Stagger goes by the weight: of the elements its Where leaves out, a share as large as each one's weight goes. With Field › Image, a Clone of dots becomes a cloud as dense as a picture is bright; on the GPU too.
- Timeline: buttons to go to the previous and next keyframe of the selection (or of any object), the time on the playhead, and a faint line down through the rows at each of the ruler's times.

### Changed
- Transform 3D's angles are Rotate X, Rotate Y and Rotate Z (were Tilt X, Tilt Y and Spin Z).
- svertik → View no longer has Original and Wire (W still toggles Wire).
- Vector Grain is now Dust, in the Repeat menu and out of Experimental: it fills the drawing with grains, each an element, so a Field › Image › Keep thins them out by a picture and Each, Color, Noise or Wind work on them grain by grain. Several times faster when its values or its drawing change, and in svertikGL one draw however many grains there are. In svertikGL a Field and an Each after it add to the grains' one draw, with no shape made per grain: hundreds of thousands of grains thinned out by a map, falling and stirring at 60 fps; elsewhere (SVG, CLI) at most 60,000 grains go on as elements.
- Values that go together (Width and Height, Start and End, Columns and Rows…) are one block of fields, and a word they share is written once. Labels end beside their controls, and the keyframe diamonds go on their left.
- Timeline: its playback buttons are one block, the current time can be typed in its bar, and Infinite, Loop and Autoplay are in a Playback menu. While it is open the status bar doesn't repeat those controls.
- One style of tabs in the whole editor, and one for text size (− 100% +). An effect's name and its Params and Info tabs stay in sight while its values scroll.

### Fixed
- Field › Image counts strokes too: a map drawn with wide strokes weighs as it is drawn. With many elements it reads the map from a grid worked out once (a scene of 260,000 copies opened in 7 s instead of 7.7 s; most of it is the copies themselves).
- A group with hundreds of thousands of shapes no longer overflows the stack.
- Timeline: keyframes after the end of the scene (one made shorter) are drawn on the ruler, veiled, and no longer jump to the end when dragged.
- The Code panel's buttons are centred in its bar, and the console's stopwatch icon is no longer cut.
- A Mirror inside a group no longer splits the group's own filters (a Neon, a Glow) in one for each reflection, which left its colours washed out; a filter after a Mirror takes both halves as one drawing.

## 0.0.73

### Changed
- Sliders have a larger, square handle on a plain light line, brighter while dragged. A switch that is on is easier to see: a dark square on the turquoise, or a white one with a thin edge in the light theme.
- The padlock of a layer or object is clearly open or closed, and in the accent colour while locked.

### Performance
- svertikGL hands the GPU each frame in one submission instead of one for every pass (a scene with Neon: 18 → 1), keeps nothing of the smoothing it won't read again, and blurs with fewer samples and smaller pictures. Neon takes fewer passes. Meant for phones; the picture is nearly the same.
- A camera that comes near or goes away from a Marble or a Sand, or from a drawing with filters, no longer stalls at every step of the zoom.

## 0.0.72

### Added
- Bake, in Gravity and Physics: works the simulation out once, for the seconds you choose, and keeps its motion, so it plays without simulating, forwards and backwards, several times cheaper. Saved in the project or in a file of its own beside it; it says when what falls has changed. Also `svertik bake` in the terminal.

### Performance
- Keep, Sort and a radial Clone's Count per ring are no longer worked out again on every frame while what their formulas read stays the same.

## 0.0.71

### Added
- Marble goes back in time as well as forwards, simulated as it goes: when the playhead is dragged in the editor, and when a page moves a paused scene with `seek` (the scroll, a slider). Before, each step back started the liquid again from 0.
- Player: `pixelRatio`, the most pixels the GPU paints per CSS px (2 by default), to ask less of a phone.

### Removed
- Texture: its presets. The pattern gallery takes their place.

## 0.0.70

### Added
- Texture: Strata. Fine lines that follow the curves of a smooth relief, as in agate or layered rock: Lines, Detail and Stretch.
- Texture: its patterns are chosen from a gallery, each painted in the colours of the effect and moving under the pointer, instead of from a list of names.
- Texture: Per copy, under Evolution. Each copy of a Clone (or step of a Morph) is a little further into the pattern than the one before: copies that shrink one behind another become tubes whose colours run inwards.
- Each, and the effects inside it, list the values of each copy (element.index, element.count, element.row…) in their Info tab; a click copies one.
- Overlap: Act. Together, as it was, or Each: every copy or letter inside the lens moves whole, around itself, instead of being bent by its points.
- Shape goes inside Field, Range and Stagger in the editor too, not only Each, and is in the Effect menu while one of them is selected.
- Shape: each value has the control its parameter has on the object (field, slider, limits), and starts at the object's value. ƒx gives it a formula. Angles can be changed too.

### Changed
- Gravity inside a Field, Range or Stagger: all its elements fall in one world, with the pull of the whole drawing, and can hit one another. Before, each had a world of its own: thousands of them took half a second a frame.
- Gravity and Physics › Rest after looks at how far the bodies go, not at their speed: a pile that trembles in its place comes to rest (before, with many bodies, it never did), and with 1 s or less they are no longer stopped in mid-air. It slows down over a second after that time, not within it.
- Shape: copies given the same values are drawn together, as a Clone's. Field on an object over thousands of copies: about four times faster while either moves.
- Field: set to Object, Distance starts at 0.02 instead of 0.35, which reached most of the drawing.
- Overlap over thousands of copies: those wholly inside or outside the lens stay copies, so moving it takes about a tenth of the time.
- Each: the pieces an effect inside it makes (Voronoi, Crack, Partition…) are the elements of what follows, so a second Each goes piece by piece.
- Marble and Sand inside an Each: every copy has its own. Before, they shared one and only the last copy was drawn.
- Relief after a Marble lights its liquid, which runs on: with Inflate, balls of glass. Before, the Marble was left in one flat colour.
- Clone: its box on the canvas follows Direction, Lattice, fixed cells and packed copies, and the line follows Forward. Before, it was always drawn centred.
- Relief › Inflate over drawings that change shape (a Voronoi with Drift): their surfaces are solved on the GPU, hundreds at once, instead of one by one on the CPU. On the CPU it is about 3 times faster too.
- svertikGL: shapes with a Texture, Relief, picture or gradient whose outline changes every frame keep their shaders. Before, each was made again every frame (135 Voronoi cells with Relief: seconds a frame). Each is drawn once, not once a side.
- Field: Noise is worked out on the GPU (several in a row too), so large grids that change with it take far less time per frame. It looks the same.
- Morph: Clone copies and letters go each to the one in its place (the first to the first) instead of at random among those of one size. Paths that only move, turn or change size keep their own curves and are far faster, and Steps between two grids of one drawing in one colour are a single draw on the GPU.

## 0.0.69

### Added
- Clone: Direction. A grid can grow from the drawing towards a side or a corner, and a line on from it (Forward), with the drawing staying where it is.
- Edges (GL): a filter that leaves only the lines where the picture changes, in the colours of the change, the drawing's or one of yours.
- Neon (GL): put it after a Texture, an Image Fill, a gradient or a Marble and it becomes a glass ball of light: coloured by its brightness with your palette, bent by a lens, with lines of light where it changes, a lit rim and a glow.
- Relief: Height › Object. The relief comes from another object (a picture, a text, a Texture, a gradient), over any fill: the colour from one place, the bumps from another.
- Sand: an Explosion after it throws its grains one by one. With an Explosion (or anything else that moves the drawing) before it, the sand no longer starts again every frame: it spills and fills the pieces where they go.
- Explosion: Motion › Inertia. Thrown at the second you say, the pieces fly on by themselves instead of stopping, with Drag and Gravity. Force goes up to 1000 % (it was 300 %).
- Glow: From › Light. What is bright in the drawing glows in its own colour. Size now reaches 200 px.
- Marble: the deformers after it (Spherize, Twist, Wave, Noise, Bend, Fold…) bend its liquid instead of leaving it in one flat colour.
- Release: From › Into. Pour the pieces into other objects (the letters of a logo): they are shared out by size, come out inside each one and fill it. The Gravity or Physics after it keeps them in, with no Solids to set up.
- ⌘0 fits the document in the canvas, as the Fit button (⇧1 still works).
- Faster on the GPU, looking the same: Marble's paint (the less Detail and Shine it has on, the lighter), Textures without Warp, and wide blurs (Blur, Shadow, Glow).

### Fixed
- Gravity and Physics: tall piles no longer sink into themselves, small pieces of a large drawing collide as they are drawn (circles were coarse polygons), and piles with many bodies at rest are several times faster.
- Soft Body with Particles: particles born on top of one another are parted gently instead of shooting off to the walls, new ones appear at the emitter and not where the nearest one is, and two soft bodies that meet bounce off each other's motion.
- Toolbar: the Fill and Stroke swatches keep their size when the paint is a gradient.
- Object Fill: what it packed goes with the container when it turns, flips or grows, instead of being worked out again every frame. With Turn at 0, the copies of a turned container now turn with it.

## 0.0.68

### Changed
- Rope goes on when its lines change while playing (Wave Lines, an animated String Art, a Path whose points move): each line keeps swinging as it was instead of starting again every frame, and it is several times faster.
- While a value of a slow effect is dragged (its slider or its handle on the canvas), the drawing waits and is worked out on release: Spider Web always, any other when it takes long.

### Fixed
- svertikGL: ropes with butt ends (String Art's, Spider Web's) were painted at half their opacity.
- Spider Web: in bent and narrow figures the web reaches the tips, has a frame all along the outline and leaves no loose ends.
- Rope after Spider Web: the threads stay tied where they meet, so the web hangs and swings as a net.
- Wind put after a Rope or a Gravity blows it too: the order no longer matters.

## 0.0.67

### Added
- Rope reads a Pin before it: each stretch between one held point and the next is a rope, on closed paths too, which keep their fill.
- svertik menu → Fork in a new tab: a copy of the scene in another tab, with its own name and its own recent entry.
- Spider Web (Draw): a web inside each closed figure, Orb (spokes and a spiral) or Tangle (threads hung from side to side and from one another); each thread an element.
- Rope: Slack (more length than drawn, to fall and hang) and Elastic (it stretches under its own weight and springs back).

### Changed
- With a Pin selected, double-clicking the canvas adds a pin there.
- Lists of points (Pin, Area › Points, Gradient › Points, Cloth): each row has an icon that selects its point, the selected one is marked on the canvas, and a labelled button adds another. Cloth's points have handles on the canvas.
- An effect's Info tab shows its whole description across the panel, in short paragraphs and lists, with its parameters and code marked.
- String Art and Spider Web are worked out several times faster, and their lines are one draw on the GPU when nothing after them needs each one.
- svertikGL: a Rope on many loose lines that stand still (String Art's, a Path with many open contours) is simulated and drawn on the GPU, as after a Clone.
- Wind is out of Experimental: it is in the Motion menu, with the simulations it blows on.
- String Art › Inside (on): the strings are cut at the outline, so on a concave drawing, a letter or a shape with holes they stay within it instead of crossing the gaps. Off, as before.
- Gradient on lines alone (String Art, Wave Lines, an open path with no fill) paints their stroke, whatever Apply to says: they have no fill to paint.

### Fixed
- svertikGL: Glass on lines alone (String Art, Spider Web, ropes, an outline with no fill) bends the lines; it changed nothing on them.
- Selecting an effect after editing a Path's points shows its handles on the canvas again.
- A Gradient over many lines (String Art) is one draw on the GPU instead of one per line: several times faster.

## 0.0.66

### Added
- Relief › Mirrors: the surface cut into little flat mirrors, as a disco ball's (Tile, Gap, Tilt), bent with the drawing by the deformers after it; Spots hangs round lights in the studio it reflects. New preset, Disco.
- Intersection (Effect menu): a point on the path wherever it crosses something, and the deformers nested in it act on those points only. With: Any, Itself, Below, Above or the Objects you choose; Radius takes the path around along; Moves says whether this drawing moves, the others where it crosses them (a frame that passes over a text bends it) or both, joined. Its points show on the canvas while it is selected, and in Wire.
- Overlap (Effect menu): its object becomes a lens, and the deformers nested in it act on what the objects below it (or above, any, or chosen) have inside its outline as it passes over them. Softness fades them towards the edge. Hide self (Intersection too) hides the object and leaves what it does.

### Changed
- A new menu, Cut, for what cuts the drawing: Boolean, Trim, Mosaic, Partition, Voronoi, Crack, Radial Cut and Damage (they were in Deform), Separate, Layers and Ribs (in Repeat). Keep, Sort and Sound (it was Experimental) are in Effect, and Cloth, no longer Experimental, in GL. Every menu goes from the most common effect to the most specific.
- The Brush tool is switched off for now (its button, B and Use as brush); what was painted with it stays as it is. The Pencil is still there.
- The Experimental effects menu shows only its icon, its name in the tooltip, and the menus sit closer together: one row in a 1440 px window.

### Fixed
- On the GPU, an outline with long curves beside very short pieces (after a Boolean, a cut, an Intersection…) no longer draws the long ones with corners.
- A Texture on a drawing bent by a deformer follows the bend smoothly: it showed the coarse triangles inside it, as kinks.

## 0.0.65

### Added
- Cloth (Experimental), done again from scratch on the GPU: the whole drawing printed on a sheet that hangs (from an edge gathered in pleats, its corners or any points), folds without passing through itself, waves in a Wind and is pushed by other objects. svertikGL only. Scenes with the old Cloth need its new parameters.
- A Wind or a Flow in the stack of a Swarm carries its copies: a grid of dots waves in the air or streams around a logo, with eddies behind it, while Avoid keeps the hole still (Speed pulls each one back to its place, Arrive how far it gives). Flow on the GPU only.
- Noise after a Clone, an Each or a Swarm moves the copies on the GPU, as Wave or Ripple do: tens of thousands of dots bunching and spreading at 60 fps. With Rigid Pieces before it each copy keeps its shape.
- Swarm › Avoid follows the outlines of the objects (a logo, letters, a ring with its hole), not a circle around their centre: Clearance is measured from them, and at 0 the elements stay just outside. On the GPU, a Swarm without Separation, Alignment or Cohesion no longer looks at its neighbours, so it costs far less.
- Marble: Start lays the inks as one of Texture's patterns (stripes, rings, checker, dots…) instead of poured, with its Size, Amount, Angle and Offset; the liquid carries where each point comes from, so the pattern stays sharp however fine it is drawn. Stir › From › Point: the liquid wakes at a point and spreads from there (Radius, Spread). Resolution goes up to 1024, and with no Shine the colours are as given.
- A Wind reaches a Cloth in the same stack whatever else the GPU draws there (a Clone with Each, Stagger or Life, Particles, Twist, Fold, Keep Bounds…), and Particles stay on the GPU with a Wind after them. Over Particles the sheet is the whole document, so those that leave the emitter are on it too.
- Texture: Stripes, Rings and Contours at Amount 100% leave no hairline of the first colour, and at 0% none of the others (Dots neither), so animating Amount goes from one colour to the other. Bands that touch blend over a pixel.
- Displace › Map › Object and Reaction's zones: a map with filters of its own (a Blur…) is read again; nothing moved.
- Cloth: where a fold lies over another, the smoothed edges of what is in front no longer leave a dark line, and translucent cloth shows the folds behind it.
- Ribs › Tilt, Tilt step and Lean: each rib laid down about its foot (90°: flat; past it, over to the other side), a little more each one from the furthest, or slanted sideways.
- Separate (Repeat): each figure of a compound path is an element for the effects after it, holes included, while the object stays one Path: a logo's pieces can fall, collide or be coloured each on its own.
- Relief › Lights › RGB: red, green and blue lights 120° apart instead of one: grey where flat, a hue for each way a slope faces (holographic folds). GPU only.
- Reaction › Zones: other objects where the pattern is denser (Density above 0) or kept out (below 0), with a soft edge.
- Relief › Horizon and Dispersion: the mirrored studio's horizon from soft to a sharp line, and that studio split by colour, so a sharp horizon shows a rainbow along it (glass, chrome). GPU only.

### Changed
- The cross beside a point (Offset, Center, Position, Pivot…) moves X and Y at once when held and dragged; Shift goes ten times faster, Alt ten times finer. A click still resets or centres it.
- Reaction moves to Experimental.
- Ribs: no rib where it has no height (Thickness 0 over flat ground), so each rib starts where something rises and Cast Shadow no longer follows flat lines.

### Fixed
- Flow added after a Particles or a Swarm (where the editor puts it) carries it just as before it, and so does a Wind; when it can carry nothing, its row says why.
- Particles on the GPU: changing how they are born or move (Speed, Direction, Area, Wind, Gravity…) while paused shows at once, not only on those born after pressing play.
- Selecting an effect of an object with thousands of copies no longer freezes the editor: its presets' thumbnails drew every copy, each in SVG; now a few hundred.
- Reaction: changing Spacing or Pattern starts the pattern again, grown, instead of squashing the old one until it died out (leaving only spirals at the edges).
- The rail shows the selection's gradient fill or stroke, and edits it there, instead of the colour for new objects.

## 0.0.64

### Added
- Clone › Lattice: grids that tile with no gaps: Square, Brick (every other row half a cell along), Hexagon (a 6-sided Polygon fits) and Triangle (every other copy turned half a turn). Still one draw on the GPU.
- Shatter 2.0 replaces the Shatter demo: a cracked triangle bursts, rains down and comes back together. The old one is kept, unlisted.
- Wire view on the GPU: Play and the canvas switch to wireframe instantly, without falling back to SVG.
- Glitch, reworked. Blocks is broken video compression: macroblocks on a Grid that gather in a few rows (Clustering), each moved sideways, repeating its neighbour or emptied. Scanlines gather about a Center (Focus, Curve: Power, Sine or Expo), thicker where they crowd (Width variation), at any Angle, rolling through (Roll). Streaks is pixel drag: rows of the drawing stretched sideways from a column or from the edge, fading in steps. RGB Split is now a filter (SVG and GPU): the picture's red, green and blue channels split along an Angle, jumping further at random moments (Jitter, Chance, Rate) or tearing in rows of a Band height. Blocks, Streaks and RGB Split change pattern on their own with Rate, no formula needed.
- Fold: a negative Amount folds the sheet the other way, crests and creases swapped.
- svertikGL paints gradient fills on deformed shapes: a Fold, Spherize or Wave on a shape with a gradient stays on the GPU (Fold keeps its light).
- The stack icon of a Polygon shows its sides, from 3 to 8.

### Changed
- RGB Split no longer holds nested effects nor has a Duo mode.
- Sound moves to the Experimental menu.
- Feedback's Persistence goes up to 5 s, with a finer slider at the low end.
- Fold's Sharp profile lights each face as a flat plane, with only a hint of shade towards the valleys.

### Fixed
- Physics › Rest after waits until the world is calm, so a burst is no longer frozen in mid-air; very thin pieces can't spin wildly. A Gravity with a delayed Time starts from the drawing as it is then.
- Arrange after Physics undoes each body's turn, so pieces land exactly in place.
- Fold keeps its light on a group of shapes in a few different paints (a text over its card).
- Marble keeps its liquid while its drawing changes shape (an animated Metaball) instead of starting again every frame, and its walls are drawn on the GPU.
- Contours and other distance fields: 3–4× faster; Inflate's membrane is only worked out when something reads it.
- Vector Grain is about ten times faster on detailed outlines.

### Removed
- Corrupt and Flow Field (Experimental). The Plotter demo's first panel is Crosshatch now.

## 0.0.63

### Added
- Tunnel (Deform): wraps the drawing around a centre, across around and down in. Profile Tunnel goes ever faster towards the centre and keeps proportions (a grid of squares becomes rings of squares); Disc goes evenly. Radius, Sweep, Width (grids of several tile sizes stay nested), Shift (animate it to fly in), Turn, Center. On the GPU in svertikGL, after a Clone too.
- Ribs (Repeat): the drawing cut like a body by parallel planes, each cut a rib standing up and raised by the height there: from Relief's Inflate membrane, the distance to the outline, or another object's brightness (a hidden white letter on black rises in a sheet of stripes). Heights read smoothly, tops as smooth curves; each rib is an element.
- Cast Shadow › Stretch: the shadow stretched away from the element's base by its height, as grazing light: raised ribs shade the ones behind, flat ones stay clean. Softness has finer bands.
- Grain › Dither: each pixel's channels on or off as likely as their value, by brightness, so greys become dots and white and black stay solid (Monochrome: black and white); after Cast Shadow a soft shadow turns into dust. On the GPU too.
- Vector Grain › Offset: the grain gathers in a crescent on the side Offset points to, a ball shaded in dots. Paint › Color: the marks in their own colour, leaving a kept drawing as it was.

### Fixed
- Layers › Image and Field › Image follow changes of the map's paint (a fading letter re-cuts the layers).
- svertikGL spreads the work of Contours and Inflate fields over frames, so many changing drawings no longer freeze the tab.
- Faster brightness maps and Cast Shadow outlines.

## 0.0.62

### Added
- Displace now offers Stripes, Waves and Grid maps with independent pattern angle, phase and movement direction in SVG and WebGPU.
- Scrape stretches a line of pixels in one or both directions in SVG and WebGPU.
- Pixel Sorting orders runs by brightness or channel in WebGPU. Transparent pixels and values outside the selected range separate runs.

### Fixed
- Avoid serializing shape parameters twice per frame when building the document cache key.
- Load blend modes directly from the scene module so effect options are available during svertikJS generation.

## 0.0.61

### Added
- Layers (Repeat): the drawing cut into nested layers, each an element (the drawing itself at the bottom): Source Distance (terraces Step px apart), Inflate (Relief's membrane cut every Step px of height: smooth hills) or Image (isolines of another object's brightness, Count levels, its brightness softened by Smoothing px: a gradient with a grey letter over it gives stripes that widen into the letter). With an Each (Transform and Color › Palette by index) and Cast Shadow: paper cut in layers.
- Cast Shadow (Style): every element casts its own soft shadow, drawn just behind it, as vectors (cached per outline, so a moving stack stays cheap); Offset, Softness, Color, Opacity.
- Texture › Contours: bands that follow the drawing inwards, from its distance to the outline or from the Inflate membrane's hills, a flat top after Levels; Offset moves each height by its share of it, the outline still: the drawing seen from aside.
- Convert to paths (an imported SVG): one svertik Path per shape, with its outline, fill, stroke (width, join, cap, dashes), gradients and opacity as values edited in the inspector; several in a group that keeps the object's place, effects and animation. SVGs with a picture, a pattern or even-odd holes stay as they are.
- Displace › Map › Object: another object (hidden, moving, a photo, or with filters of its own such as Ink) is the map that moves the drawing: by its brightness towards Direction, or by its red and green for x and y; mid grey and where it draws nothing leave it still. On the GPU too.
- Field › Object › Outline only: full on the other object's outline and fading over Distance to both sides, a band that follows the edge.
- Transform › Scale X and Scale Y side by side with a lock (on to start with) to change them in proportion, as width and height.
- Timeline: a double click on a key takes the playhead to it, selects its object or effect and focuses its value's field.
- Field › Image: another object as a map, each element weighted by how bright it is under it (fills, gradients and pictures, hidden or moving): a hidden photo makes a Clone of dots a portrait. Pictures are read in the browser and by the command line.
- An effect that works on a group's objects (Physics) is added as a group of its own: named after it and drawn with its icon in the objects tree, at the top level when nothing is selected, ready to drag objects into.
- Feedback (GL menu, a filter): the picture keeps its history, each frame turned, grown and moved about a point of the document and faded by Persistence under the drawing now: trails, tunnels and vortices; over the whole document, on the GPU.
- Texture › Custom: `pixel.d`, how far inside the drawing's outline (0 on it, 1 at the deepest point): bands of it follow the drawing's shape as contour lines (with `noise2`, a shape in flowing stripes; under a Relief, the value is the height).
- Object Fill (Repeat): the drawing (a container) filled with copies of other objects, each as large as fits where it goes and turned to fit, until they cover Fill of it; Size (the largest), Size variation (smaller ones fill the gaps), Turn, Pressure (each copy then grows until it touches its neighbours), Gap (negative: neighbours overlap), Seed, Hide container. Each copy is an element, in Order (largest first, from an Origin, bottom up or top down), so a Stagger after it brings them in one after another.
- Release (Motion): lets the elements (Clone copies, letters, pieces, Object Fill copies) out one after another, Rate a second from Start, Above the drawing (Height), from a Point (Spread) or in place; a Gravity after it fills a container as poured.
- While a value in the side panel is dragged, Object Fill shows a quick draft and works out the real packing when the drag ends.
- Generate outline (an object holding a PNG, WebP or other picture): traces the opaque part of the picture, so the object becomes that shape filled with its picture; Object Fill, Physics, Clone › Object and the rest see its silhouette instead of its rectangle. Remove outline goes back.
- Object Fill makes each copy again with seeds of its own: a Color › Random (or any effect with a Seed) in the copied object gives each copy its own result; and it follows a change of the copied object's colour.

### Fixed
- Relief › Inflate is a smooth membrane (a soap film: a circle becomes a sphere, thin points taper with no seam) and goes up to 300 %.
- A key on a parameter the scene doesn't write yet starts from its default (it was empty, so it didn't animate).
- Typing into a number field reached with Tab keeps the first digit.
- Texture › Size has a finer slider at the useful small sizes; Texture › Offset is one X/Y field with a reset.
- svertikGL: a Color › Palette inside a Field, Range or Stagger after a Clone no longer takes the copies off the GPU: they stay one draw, each mixing in its palette colour by its weight (a radial Clone of ~1800 donuts went from 1800 separate shapes to one draw).
- The rail's fill and stroke pickers show the selected object's colours as drawn (its shape's defaults when it keeps none, and an imported SVG's own), and the rail's again when nothing is selected; swapping fill and stroke with a selection swaps the object's (an SVG's too).
- The presets of an effect after a simulation or Object Fill no longer stall the editor: their thumbnails leave out the simulations before the effect (Gravity, Physics…, which each thumbnail ran again from the start), and those of the looks the GPU paints (Texture, Image Fill, Relief, Glass, Fold, Marble) show them on the drawing alone, without the copies made before them, as filters' do.
- Object Fill and Physics/Gravity are much lighter with many copies: Object Fill's copies are placed copies of their object (as Clone's), Physics moves them by their matrix without making their points, and on the GPU copies with a picture or texture are built once and drawn as instances, one draw per drawing even where copies of several drawings overlap (each copy at its own depth, as in SVG): a scene of 326 picture copies falling takes about 19 ms of CPU and 19 ms of painting a frame, from 36 and 87, in 2 draws instead of 326.
- Physics and Gravity keep a state every frame instead of every quarter of a second, so a Time that runs backwards (`8 - scene.time`) replays a few steps a frame instead of up to thirty.
- Object Fill: a picture or texture in a copied object goes along with each copy.
- Physics and Gravity: a body let out by Release is born where it comes out, instead of starting as part of the nearest body already there (they came up from the bottom of the pile).
- Stagger, Range and Field keep the drawing's order: what is not an element (a container behind its copies) no longer comes out in front.
- Sand: a jump in time shows what playing would have reached: catching up, each step pours as Pour was then (an animated Pour too), also when many steps run in one frame.
- Glass: straight ribs, rings and spokes stay within the drawing (as Blocks), instead of smearing it outside its outline.

## 0.0.60

### Added
- Glass › Layout › Blocks (Pavés in Spanish): a grid of square lenses, as glass blocks, Rib width px across, turned by Angle; Bulge magnifies each about its own middle. It stays within the drawing. GPU only; presets Glass blocks and Tiles.
- Sand (GL): sand poured from above fills the drawing up, simulated on the GPU: the grains fall through everything and settle inside the drawing, in all its parts at once, sliding off each other until it is full; then they fall past it. Pour (animate it to stop), Stream width and Stream at, Drop height, Fall speed, Grain, Shade; Coloring: one colour, each grain one of Colors at random, or Colors in layers every Layer time seconds; Grain shape: each grain drawn as another object, turned at random (Turn); Heap: grains stray and overlap, a heap rather than a grid. Only the sand settled in the drawing is painted (Falling grains: the rain too), in its fill colour.
- Halo › Blend: how the halo is laid on the drawing (Inside) or on the Halos before it; what is behind the object is still the object's Blend.

## 0.0.59

### Added
- Width Profile (Draw): the stroke becomes a filled band whose width changes along the path, constant, by pen pressure or by the hand's speed where it was drawn (a Pencil stroke's gesture: faster, thinner, down to Thinnest at Fast px/s), with Taper start and Taper end (px) and round or flat ends. It takes the stroke's colour; a fill stays behind it. By `angle`, a broad nib held at Nib angle: calligraphy.
- Brush (B): paints like an object of the scene, the brush (right click › Use as brush). A brush with effects gives each stroke those effects and its stroke and fill; a brush whose Clone places copies along a sample Path (stamps) brings a copy of itself along each new stroke, which takes the sample's look (hidden if it is). Each stroke is one step to undo.
- While the Brush is on, a bar along the bottom of the canvas (its whole width) shows the brushes as squares, each painting a sample stroke on a backdrop it reads on: ten basic brushes of different kinds, always there (Brush and Ink: bands by speed; Calligraphy: a broad nib; Dry brush and Charcoal: marks of bristles bent along the stroke; Spray: fine specks; Hatching: short slanted strokes; Splatter: drops scattered along it; Rough; Dots), then every object used as a brush, which the scene now keeps (`brushes`, a list of ids; rendering ignores it) and a small × takes out of the list. Click one to paint with it. A brush that places a drawing along the stroke paints one group per stroke: the drawing and the stroke it follows (with a basic brush, visible but unpainted, so its points can be edited). Hovered, a square zooms into the stroke's middle; held down, it shows large over the canvas, following the pointer over the others, until released. Size, at the start of the bar ([ and ] too), scales what it paints. On the canvas a ring shows about how wide it paints, and the stroke shows made with the brush while it is drawn.
- Flow (GL): a fluid, simulated on the GPU, that carries the Particles after it (Catch: how closely they follow it): it streams in Direction at Speed with Turbulence and Vorticity, and goes around Obstacles (other objects, which may move), on a square grid Reach beyond the object (Resolution cells across).
- Particles › Emitter › Object: the particles are born on another object's outline (going outward) or anywhere inside it; Inside, Falloff (px) and Densest towards make them densest on one side and thin out away from it.
- Marble (GL): the fill becomes inks of a palette in a liquid held inside the outline, simulated on the GPU: slow eddies stir it (Speed, Eddy size, Change, Vorticity), Drops of the inks fall in and spread, Detail darkens the threads where inks meet and Shine lights it as wet. Seven presets (Inks, Ebru, Oil slick, Lava, Paint pour, Storm, Calm), whose thumbnails show the liquid when the canvas paints with the GPU. Filters after it keep it on the GPU.
- Ink › Marks: Lift takes ink away (as before); Stain lays more of it there instead, in Color, mixed with the drawing by Blend, Amount of it.

### Changed
- Head start also puts Particles and Marble ahead.
- A right click inside an object's box opens its menu even where nothing of it is drawn (a gap between copies, a ring's hole): a selected object first, otherwise the frontmost whose box holds the point.
- The Pencil keeps a point wherever the gesture changes (speed, pressure), not only the shape, so a straight stroke drawn slow then fast still thins out along it.

## 0.0.58

### Added
- The tool in use and how it is used, on a line at the top of the canvas (Select, Edit points, Path, Text and each shape: its gestures and keys), while drawing too. It follows View → Info.
- Pencil (⇧P): drag to draw freehand; on release the stroke becomes an editable Path of a few smooth points (corners where it turns sharply), closed when it ends where it began. It stays armed for the next stroke. `freehandContour()` in the engine does the fitting.
- The Pencil keeps how each stroke was drawn: every point of its Path holds a `gesture` (pointer speed, pen pressure, time). A Clone › Object › Contour along it gives each copy the gesture where it sits, and Each reads it as `element.speed` (px/s), `element.pressure` (0–1; a mouse gives 0.5) and `element.time` (s from the stroke's start): copies smaller where the hand went faster, on the GPU too. Inserting a point keeps it.
- Simplify (Deform): redraws every path with fewer points, smooth curves within Tolerance px with corners past Corner angle, for hand-drawn strokes, imported SVGs or traced outlines; a drawn stroke keeps its gesture. On a Path, as its first effect, Apply writes the result into the Path's own points and removes the effect (Undo restores it).

### Changed
- A shape's stroke options (width, join, cap, dashes, behind fill) have their own Stroke section in the inspector, shown when Stroke is on, instead of sitting under Style.
- The Path tool has a pen-nib icon; the pencil icon is the Pencil's.
- Delete reads in red in the objects' menu; in a layer row only the bin turns red on hover (no longer the pencil, ungroup or lock).

### Fixed
- Delete while drawing with the Path tool takes back the last point drawn, instead of deleting the selected object.

## 0.0.57

### Added

- Blend on Gradient, Image Fill and Texture: normal puts the paint in place of what the fill had (a Gradient after an Image Fill now shows the gradient); another mode lays it over that, blending with it (a gradient multiplied over a photo, a picture screened over a gradient), in SVG and on the GPU. Opacity, under Blend, lays only part of it (what was there shows through).
- Swarm › Avoid: the elements keep Clearance px away from every element of other objects (each copy of a Clone, each letter), the harder the nearer: clear round holes that follow them as they move. On the GPU too, avoiding another Swarm simulated there (its copies read back from the GPU each frame) without taking it off the GPU.
- Network › Mode: Mesh triangulates the shapes (a distributed net, without links longer than Max distance); Hubs makes some of them hubs spread over the set, links every other to its nearest hub and the hubs by the shortest tree (one hub: a star; several: a decentralized net). Nearest is the one there was.

### Changed

- Preset thumbnails keep their drawing in sight: one that would hardly show on the canvas's colour (a pale drawing on a pale canvas) gets a backdrop that contrasts with it.
- Resizing the document keeps the editor's zoom and framing (it grows or shrinks around what is in view); it is fitted only when it gets a size or loses it.
- Switches (on/off controls) have the fields' border; in a selected row of the light theme, one that is on goes dark so it shows on the accent.

### Fixed

- The project name's field closes when another scene opens (a demo, a file, a new one), without renaming it.
- Relief › Inflate (and Occlusion) on a drawing with many pieces of outline (a Twist after a Gradient, a long text) took seconds each time the drawing changed, freezing the editor while editing its shape: its field is now worked out 50 to 140 times faster, the same as before, and while the shape keeps changing (a value dragged) at half the detail, made in full once it stops.

## 0.0.56

### Changed

- Typing in a text keeps the canvas on the GPU (it used to switch to SVG and lose the GPU's look): the text shows dimmed under its field.

### Added

- A right click on an object (in the stack or on the canvas) opens its menu: Copy effects (its whole stack, with the keys that animate it), Paste effects on every selected object (after theirs) or Replace effects (instead of theirs), Duplicate, Group and Delete. A picture leaves out the effects it can't take.

## 0.0.55

### Added

- Lists of points and palettes animate: between two keys each point moves and each colour blends into the one at its place (a palette reordered between keys glides). Gradient › Points keys its places and colours with one diamond. Point and palette rows reorder by dragging their handle, or with Alt+↑/↓.
- Angle dial: beside every angle field and the object's Rotation, a small dial points where the angle points (0° up, clockwise) and shows the whole turns (2×); drag it round to turn (it goes on counting turns past 0°; Shift snaps to 15°), arrows step 1°.
- Gradient › Points (a mesh gradient): colours placed anywhere on the drawing, each point with its colour, blended smoothly between them (Sharpness: from soft to almost cells), up to 16; drag the points on the canvas. Painted by svertikGL; SVG, the command line and Lottie draw a radial gradient through them, an approximation.
- Relief lights a gradient fill too (Gradient › Linear, Radial or Points), rounded by Inflate or Dome: a gradient sphere with its shine, reflection and iridescence. GPU only.
- Number fields work sums out: 360*2 is 720 (+, −, *, /, brackets).
- Drawing a shape shows its size beside the pointer (a line: its length and angle).

### Changed

- X and Y of every point field are one field, a line between them. In lists (points, palette colours, recent files, pinned console lines) the remove button is small and shows while the row is pointed at. Option buttons (Kind and the like) are in small capitals.

### Fixed

- Halo on the GPU: an even edge on slanted and round outlines, without steps (the distance is measured from the outline itself, to a fraction of a pixel), and no light seam between the drawing and the halo.
- Relief › Inflate: no steps along the outline (the rounded surface now meets the outline where it is, not on the field's grid), and narrow points (a star's) rise into the drawing instead of staying flat.

## 0.0.54

### Added

- Deformers on images: Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Compress, Perspective and Fold bend an image's picture on the GPU (a finely cut mesh, its adjustments included); SVG lays it on the bent outline's corners. Shear too, everywhere.

### Changed

- Image adjustments are effects of the stack now, one each in Filters › Image adjustments (only for images): they can be keyed, switched off, reordered and repeated like any effect, and add up in the stack's order. Tint is Tint balance (`tintbalance`). The object's `adjust` field is gone; its Adjust section keeps only Apply, which bakes the stack's adjustments into the picture and removes them.

## 0.0.53

### Added

- Image adjustments: an image object's own Brightness, Contrast, Levels, Shadows, Highlights, Gamma, Fade, Saturation, Vibrance, Hue, Temperature, Tint, Sepia, Colorize (with its colour), Invert, Posterize and Threshold (numbers or formulas), added from Filters › Image adjustments (only with an image selected) and shown in its Adjust section and applied to the picture before its effects (the matrix ones in the order added). A curve, one colour matrix and a few steps after it, in SVG and on the GPU alike (`adjust` on the object). Apply (after a warning) writes them into the picture's pixels and removes them; Undo brings them back.

### Changed

- The object's Replace SVG… button is now just Replace.
- An image takes more effects: Clone, Mirror, Echo, the effectors (Step, Stagger, Range, Field, Each, Oscillate, Wiggle, Pulse, Shake), Follow Path, Look At, Arrange, Hop, Swarm, Gravity and Rigid Body, besides Transform, Opacity, Mask and the filters (what moves, turns or copies it whole).

## 0.0.52

### Added

- Glass › Taper and Center: ribs widest at the Center, each one narrower outwards; Bulge: each rib magnifies what is behind it along its length, most in its middle (rounded ends). GPU only.
- Glass › Layout › Rings: concentric rings around the Center, a round lens in the middle; Offset makes them flow out like ripples, Shift turns what is behind each ring, Taper narrows them outwards. GPU only (SVG draws straight ribs). Layout › Spokes: ribs out of the Center (Spokes, how many), wider outwards, turned by Angle; Shift and Bulge along each spoke. GPU only (SVG draws straight ribs). Presets Concentric, Ripple, Spin, Sunburst, Pinwheel and Petals.
- Glass › Bulge no longer clips what it magnifies past the drawing's box (the filter's area grows with it).
- Ink presets: Risograph, Screen print, Watercolour, Dry brush, Stamp, Roller and Worn.
- Glass presets: Stacked (slivers of the drawing with rounded ends), Barrel, Tapered and Bloom (ribs flowing out of the centre).
- Shape (Each › Shape) works inside a Field, Range or Stagger too: each copy goes only as far as its weight from the shape's own values (a circle Field that widens the copies towards its centre), and a Shape after another starts from what that one gave the copy.

### Changed

- Licence: svertik's own code moves from MIT to the GNU General Public License, version 3 only (GPL-3.0-only), for every change after commit 689171e (0.0.51). Copies received under MIT keep its permissions; NOTICE keeps the MIT notice and lists third-party code, which keeps its own licence. Exported SVG, PNG, MP4, Lottie, Animated SVG and scene JSON carry no svertik code; Web (.zip) and the player do (see README, License).
- Every build carries its licence and notices: LICENSE, NOTICE, SOURCE.txt (the exact commit it was built from and how to build it again) and THIRD-PARTY-NOTICES.txt (each bundled package with its licence), plus a comment with that commit at the top of each script. Export › Web (.zip) packs them with the Play page; npm packages get LICENSE and NOTICE when packed. The svertik menu shows the licence and links to the source of that build (Source code and licence). Deploy and publishing refuse builds from uncommitted or unpushed changes.

### Fixed

- Glass on the GPU: the edges between ribs are smooth, without steps on tilted ribs and rings (a pixel across an edge mixes both ribs).
- Fold after an Echo stays lit on the GPU when the echoes fade (each echo with its own opacity), and after a Clone whose copies overlap (a radial Clone of donuts: each copy drawn on its own). Before a Clone or an Echo at the end of the stack it is lit too: each copy or echo is folded on the GPU before it is placed (each echo with the Fold it had then).
- A filter after a GPU deformer (Grain after Fold, for instance) no longer cuts what reaches past the drawing's box, such as a Fold's crests; the selection box also follows the deformed drawing.
- Editor canvas on the GPU: objects with a blend mode (Overlay, Multiply…) blend with the document's background, as the exports do (they blended with nothing, so a light Overlay rectangle showed on white).
- Presets: four a row, in a box whose height is dragged from the bar under it (at least a row and a bit; remembered in the browser, double-click for the usual one), so the effect's values stay in sight. Glass and Fold thumbnails are painted by svertikGL when the canvas uses it (rings, spokes, Fold's light).
- Light theme: fields stand out from the panel (lighter fill, visible border).

## 0.0.51

### Added

- Glass (Filters): fluted glass in front of the drawing. Ribs of Rib width at an Angle, each a lens (Profile Lens: thin seams and S-shaped edges; Wedge: a prism): Refraction, Shift along the rib, Frost (blur along the ribs); animate Offset to slide the glass over a drawing that stays put. On the GPU also Dispersion (red and blue apart).
- Glass presets: Reeded (tilted ribs, blurred along, colour fringes), Fine, Wide, Subtle, Prism, Drift (the glass slides across) and Focus pull (sharp and blurred in turns); Blur › Streak (a motion blur along a slanted line).
- Blur › Direction › Angle: a motion blur along a line at any angle (plus the object's rotation), on the GPU and in SVG.

### Changed

- A text's layer takes the first word of its text again when the text changes, while its name still comes from the text (a name given by hand stays).

### Fixed

- Preset thumbnails draw only what the preset needs: the stack up to that effect, without other filters (a filter's presets on the drawing alone, without its copies). A Clone's presets on an object with Glass took the page down.
- RGB Split under a filter (a Blur after it) or on many elements (a Mosaic's strips) painted only its green plate: its plates add up again, in SVG and on the GPU.

## 0.0.50

### Added

- Echo (Repeat): copies of the drawing as it was earlier in the animation, Delay seconds apart, behind it or in front (Order); animate its scale, position or shape and the echoes trail it. Each echo is an element (index 0 the drawing), so Color by gradient or palette, Each, Field or Stagger style them; Fade, Follow placement and Loop (echoes before 0 from the end of the timeline).
- Reset frame (inspector, rotated objects): the rotation goes into the drawing (a Transform right before its first Repeat effect, or at the end) and the object's own rotation to 0: it looks the same, its frame is upright and what its effects make (a Clone's grid) is laid out upright.
- Keep presets: Disc, Ring, Frame, Checker, Diagonal, Scatter and Reveal (grows from the middle outwards).
- Boolean presets: Union, Subtract, Intersect, Exclude, Fuse (Bridge 12 px) and Weld (necks that grow and shrink).
- Boolean › Union › Bridge (px): also joins elements less than twice that far apart, with joins rounded to that radius and outer corners kept exact (a morphological closing): grids of squares fused at their corners.
- Keep (Repeat): leaves only the elements (Clone copies, letters, pieces…) where its Where formula gives more than 0; what follows counts only those (a grid cut to a disc: `1 - step(0.7, element.distance)`). Unlike Each's Where, the others are gone.
- Sort (Repeat): draws the elements in the order of its By formula, the highest in front (Reverse: the lowest): `-element.distance` puts the middle in front.
- svertikGL: Relief's Inflate field is shared by the same drawing at other places and sizes.
- Clone › Per ring: a radial Clone adds that many copies in each ring outwards (Count 4, Per ring 1: 4, 5, 6…), and a Count formula may read `this.ring` (1 the innermost: `3 + this.ring`); `element.ring` in Each gives a copy's ring, 1 the innermost up to Rings (SVG and svertikGL).
- Relief › Inflate rounds the drawing itself from its outline (a circle becomes a sphere, a letter puffs up), over a Texture, an Image Fill or a plain fill, Occlusion darkens it towards the outline, and Dome bulges the whole drawing (all its pieces: Voronoi cells, letters) as one sphere; on single shapes and on a Clone's copies (one draw), svertikGL only.
- Variables (document and Props) have a type: Number, Integer (read rounded), Switch (1 or 0, a checkbox) or Text (shown in a Text with `{{$name}}`, taken by char()/word()), and an optional title and description (an ⓘ beside the name), set in their settings. A uses button lists the objects, effects and variables that read one; a click goes there.
- A new text takes its first word as its name as it is first typed ("hola mundo" → Hola; Hola 2 if taken).
- Area › Points on Blur and the other filters with an Area: as many points as wanted, each with its own amount, blending by distance between them. Blur and Displace points carry px and Grain's its Amount, and the effect's own Amount is hidden in that mode; Tone's points are how much of the effect (0–100 %). On the canvas each point is moved by its handle and a ring around it sets its amount (as large as the blur, for Blur); a double click on a point (or Delete on its handle) removes it. New presets: Blur › Depth and Focus, Grain › Fade, Displace › Melt; Tilt-shift is graded.
- Gradient › Via opacity: the middle colour has its own opacity, so a band can be denser (or fainter) than both ends, e.g. a dark ring that fades towards both edges. Via color and Via opacity show only with Via on.

### Changed

- Export menu: Animated SVG comes right after SVG.
- A single rotated object's frame turns with it on the canvas (its corners, edges and rotate handles too), instead of the upright box around it; a skewed one keeps the upright box.
- While an effect's handle is dragged on the canvas, the box beside the pointer reads its value as the inspector does (its unit, percentages, degrees; only the dragged point's value), and sizes and the Donut's inner radius say px ("235 × 16 px").
- Blur with an Area grows with it, from sharp to Amount, instead of fading a sharp picture into a blurred one (no double image halfway), in SVG and on the GPU.

### Fixed

- Each keeps the elements in the order they are drawn (it used to redraw them in order of their number).
- A text made in the editor turned on its anchor (the start of its line) instead of its pivot: the engine took `updateRate`, which every such text has, as the sign of live values. Now only a text with `{{…}}` turns on its anchor, and the canvas draws and uses the pivot the engine turns on.
- A filter on a group (Grain, Blur…) no longer takes away its children's blend mode: in a Multiply group with Grain the children went on covering each other instead of multiplying (SVG and svertikGL).


## 0.0.49

### Added

- Sound: nine more materials (Marimba, Bell, Pluck, Bass, Pad, Click, Kick, Snare, Hihat) and a Character section that shapes any of them with sliders: Length, Brightness, Echo, Reverb.

### Changed

- Sound no longer offers Custom: the Tone.js patch text left the editor (a scene's JSON may still give its own `patch`, which replaces the material).
- Event: Time and Random seed sit in an Advanced section, folded.
- Wind › Steady also says how far the eddies travel with the wind: at 0 they stay where they are and change there, so air that only stirs curls the same way in every direction (it used to stretch everything along Direction).
- Editor: notices without decorative separators; a composition's Time key and Follow scene time buttons go one under the other when their labels don't fit side by side.
- Sound at no volume leaves no note, so a Volume formula of `element.index` gives each element its own Sound within one Event.

### Fixed

- Particles on the GPU can be picked and dragged on the canvas by their emitter (the circle, box or line they are born in), not only by one of the engine's 512 stand-ins the size of a particle.
- A filter (Blur…) over Particles on the GPU covers the whole document: it showed only a small square, the particle's own box.
- Sound's Pan: notes sat in the middle whatever the place; now each sounds left or right where it happened.
- Sound on phones: a tap now turns the sound on (it could stay off for good: a start tried outside a tap was left pending and the taps after it were ignored); Tone.js loads with the scene.
- Sound no longer rasps when many notes sound at once or the device is busy: the output goes through a compressor and a limiter, and the audio runs with larger buffers.
- Play: the "Click or tap to hear the sound" notice and the buttons stay over a scene painted by svertikGL, and the notice lets touches through.
- Physics: an Acceleration that changes (a formula, e.g. following a phone's tilt with `scene.device.tiltX`) goes on from where the bodies are; it used to start the world again on every change, slower and slower, with bodies jumping from wall to wall.

## 0.0.48

### Added

- Reaction (GL, filter): a reaction-diffusion (labyrinth, spots, holes, coral) grown over a group from frame to frame, its stripes finer where the drawing is light (the drawing's brightness is the map), drawn as outlines or filled.
- Arrange › Then: more destinations after To, one each 100 % of Amount (200 %: the first of Then…), so one Arrange takes a Clone from layout to layout; on the GPU too (nested in a Stagger, Field or Each it is the engine's).
- Dialogs: buttons that stand out from the dialog, and room for Save.
- Camera: Zoom in the inspector (1 / scale, up to ×100), Flip and Stretch apply to the view, and it is never dragged; presets (Still, Push in, Pull out, Handheld, Earthquake, Pan, Drift, Breathe, Dutch tilt, Spin) write its movement as formulas.
- Fold (Deform): the drawing as a sheet folded in pleats, soft or sharp (an accordion); Amount folds it from flat (0) through half as wide (50 %) to closed up into its Origin (1), with Perspective (crests nearer and taller, creases shorter); svertikGL lights each pleat (Light, Shine, Shadow, Highlight, Lighting), every face shading from its crest into the crease. Presets: Curtain, Accordion, Folded card, Folded map, Close up, Rippling sheet. It nests in Keep Bounds on the GPU, and a text's letters in one paint are drawn as one batch.
- Swarm › Aim Outline: each element heads to a spot of its own on the goals' outlines, spread evenly (surround an object with a hidden ring, write a word), and Flow moves the spots along them; on the GPU too. New effects whose Time follows `scene.time` by default (Swarm, Hop, Life…) now start with that formula in the editor instead of a frozen 0.
- Cameras: a `camera` object, first in its layer, through which the layer is seen (X, Y, Rotation, Scale as zoom; animated as any object); layers without one stay put, and `follow` + `depth` give parallax. Utils → Camera. Export warnings are shown in Spanish when the editor is.

## 0.0.47

### Added

- The editor no longer goes back a page with a sideways swipe on the trackpad.
- Hop (Motion), on the GPU as one draw after a grid Clone: grid elements move to neighbouring cells and stay there, every Interval a Share of them, eased over Travel; deterministic in time. A Clone per layer, each with its own Hop, gives layers that rearrange on their own.
- Noise functions for formulas: `perlin`, `fbm`, `worley` and `cells`; in a Texture's Custom formula they are three.js's MaterialX noises on the GPU. Texture gains Bubbles (Worley cells) and the Foam preset.
- Inline (Deform): only bands along the inside of each filled shape's outline (Width, Lines, Gap): hollow letters, letters of several inner lines; animating Width fills a shape from its edge inwards.
- Text formulas `char("letters", index)` and `word("one|two", index)`: a text shows the character or word a formula picks, so letters can change over time.
- Texture: Stripes, Rings, Dots, Smoke, Marble, Wood, Caustics and Glitter, Warp (noise that bends any pattern) and Custom, a ƒx formula of `pixel.x`, `pixel.y`, `pixel.r`, `pixel.a` and `pixel.t` painted per pixel on the GPU. ƒx gains `noise2(x, y, z?)`, smooth noise over a plane.
- The stack panel nests an effect in the container right above it when it is dragged to the right (as it already took one out when dragged to the left).

### Changed

- A text's Weight and Italic are one Style list (Regular, Bold, Light Italic…, only those its font has), and the font field is as wide as the lists under it.
- Texture presets for the new patterns: Smoke, Wood, Pool, Glitter, Liquid, Halftone, Vortex (a Custom formula); Marble uses the Marble pattern.
- Feather › Radial fades the whole drawing from its centre (a word as one), not each letter or piece; inside an Each, each element its own.
- Gradient spans the whole drawing it is given (a text's whole word, a Clone's whole set) instead of each shape's own box; inside an Each every letter or copy still gets it whole.

### Removed

- World: a ready-made 3D scene inside a shape was not a tool to author with. Texture becomes the place for living surfaces instead.

### Changed

- Document › SVGs is now **Included SVGs**. With it off, saving writes the project's SVGs next to it (the editor asks once for the project's folder, and rewrites only those that changed; without folder access it downloads them), instead of leaving them for you to keep.

## 0.0.46

### Fixed

- Rigid Pieces after a Clone is far cheaper: svertikGL keeps the copies as one draw and moves each one whole in the shader with the deformers after it (it used to break them into hundreds of separate shapes); on the CPU, whole pieces no longer work out the bending they would have mixed with, and Keep Bounds asks its deformers only for the points it needs (about 16 ms to 7 ms for 900 tiles).
- svertikGL keeps a Random Instance's copies on the GPU with up to 64 drawings (it was 16): past that, every copy and its Each went back to the CPU, and each reshuffle stalled the frame.
- svertikGL builds an Each's shape fine enough for its largest copy, looking at a stretch of copies more each frame: one copy grown among others that shrink (a dot that the grid shrinks back into) no longer turns into a polygon or a diamond.
- Play and the embeddable player painting with the GPU find what is under the pointer in the frame's geometry: Physics' Click push, Drag & throw and Double-click burst, and clicks on objects, work again (the editor's hit-testing moved into the engine, `objectsAt`)

### Added

- `scripts/gl-frame.ts`: paints one frame of a scene with svertikGL on the machine's GPU (Deno's WebGPU, no browser) and writes a PNG; the website's demo previews use it for what only the GPU paints.

- World (GL): a 3D world raymarched inside a flat shape on the GPU: Sphere, Blobs (metaballs that drift and melt together) or an endless Lattice, with its own camera and Relief's light and finish; one draw on a Clone. Presets Planet, Lava, Mercury, Grid.

- Relief › Parallax: the pattern or picture shifts by its height as if seen from View angle (animate it for depth). Preset Deep.

- Relief › Finish: Reflection of a procedural studio (sky, ground, a bright horizon; Env rotation), Metalness and thin-film Iridescence. Presets Chrome, Gold, Brushed, Soap and Beetle; new demo: Finishes.

- A Shaders menu for what svertikGL paints per pixel: Texture and Relief.

- Relief (GL menu): light and depth over what a Texture or Image Fill paints, per pixel in svertikGL. The pattern's height (Voronoi cells that bulge, Noise hills, bevelled Checker squares) or the picture's brightness, lit from a light angle and elevation that stay put in the document, with Ambient, Specular and Roughness; one draw on a Clone too. Presets Stone, Hammered, Emboss and Glossy; new demo: Surface.

- Texture (Shaders menu): a procedural pattern inside the fill, worked out per pixel by svertikGL: Checker, Noise or Voronoi in the colours of its list, with Size, Rotation, Offset, Seed and an Evolution to animate. Local keeps it on each shape (each Clone copy its own, turning with it); World makes it one pattern across the document that the shapes are windows on. On a Clone (and Clone › Each) it stays one draw. SVG, animated SVG, Lottie and the command line draw the fill colour, and say so. New demo: Windows.
- Image Fill: Mapping (Local, World: the picture over the document, shapes as windows), Rotation and Repeat (Repeat, Mirror; on the GPU). After a Clone each copy now shows the whole picture fitted to its drawing (they all showed the same small patch), and in svertikGL a Clone with an Image Fill stays one draw instead of a draw per copy.
- Presets for Texture (Stained glass, Cells, Marble, Fog, Checker) and Image Fill (Tiles, Kaleido); their thumbnails are painted with svertikGL when the canvas is.
- PNG export paints with svertikGL when the canvas does, as the MP4 already did: what only the GPU draws is in the picture.

- Keep Bounds (Deform): the deformers nested in it (Twist, Wave, Spherize…) stay inside the drawing's box. Edges fades their movement out towards the outline, which stays in place (Softness: how far in the fade goes; a corner handle on the canvas); Box lets them act in full and stretches the result back into its box. svertikGL draws Edges on the GPU when every deformer in it is one the GPU does.
- Keep Bounds presets (Swirl, Hard rim, Fisheye, Pond, Flag), each with the deformer it holds; effect presets may now bring what goes inside the effect. New demo, Hold the Line: a twisting text block, a rippling grid of dots and a breathing lens on a grid of squares, each in its own frame, on the GPU in Play.
- Merge overlaps: importing an SVG whose fills have pieces that overlap (which svertikGL can't fill for many copies at once) shows a notice with a button that makes each such fill the surface it paints, with outlines that never cross; the object's inspector keeps the button while it has any. In code, `overlappingFills` and `mergeOverlaps`.

- The embeddable player (`svertik.js`) paints with the GPU (svertikGL) where the browser has WebGPU, as Play does; svertikGL is a chunk of its own, downloaded only then; `renderer: 'svg'` / `data-renderer="svg"` keeps SVG; `player.renderer` says which paints
- svertikGL builds three.js's WebGPU renderer without the WebGL2 fallback and with only the basic materials, and the apps take three.js from its sources: the GPU's download is about 50 KB (gzip) smaller
- Life: Brian's Brain and Star Wars (Generations rules, `B/S/C`, with dying states) and Rule 30, 90 and 110 (elementary, one row per generation, rolling up; `W` and a number); Start › Center; `element.state`
- Life (effector): a cellular automaton on a grid's elements, Conway's rule and others (or B/S of its own), starting at random or from target objects as competing species; nested effects on the live cells with Fade; `element.alive`, `element.age` and `element.species` for an Each after it
- Swatches tab (beside Stack and Document, after Illustrator's Swatches panel): the document's colour groups, saved with the scene (`palettes`), edited in place (pick, drag between groups, remove, rename, sort by lightness, apply to the drawing); Add used colors; libraries (svertik's, chromotome's 172 palettes for generative art by Kjetil Golid under MIT, and this browser's) applied to the drawing or copied into the document; import `.ase`, `.aco`, `.gpl`, `.hex`, text, CSS or a Coolors link; export `.ase`, `.gpl`, `.hex` or CSS. Palette parameters (Color, Corrupt) can load any palette
- Play (the editor's and the page): a button puts it in full screen and takes it out, where the browser allows it; in the editor's Play, Esc leaves full screen first and a second Esc goes back to the editor
- Each › Where: a formula of the element (`step(0.5, element.random)`) that leaves out the elements where it gives 0 or less
- Inside Each, a copy made of several elements (a group's children, a copy of copies) has them as its elements, so a nested Boolean or Step works within each copy
- Clone › Grid › Cell › Fixed: cells of a size of their own (Cell size, px) instead of the drawing's, and each copy fitted into its cell by its own box (Fit in cell: Contain, Cover, Stretch, None). A Random Instance's grid then stays the same whichever drawings are chosen
- Pack is gone (the button in the Stack, Pack and Unpack in the inspector, `packed` in scenes): a composition is what holds a state. A scene saved with packs no longer draws them. Boolean › Convert to path still bakes its result into an SVG object
- Halo (filter): matter around the drawing, outside its outline, in its own Color. Its strength follows the distance to the outline: Density at the edge, none from Reach on (up to 1000 px), thinning out along Falloff. Reach variation and Density variation make it uneven along the outline, each by a slow noise of its own (Scale, Seed). Side › Inside puts it within the drawing, from the outline inwards. Matter (svertikGL): Turbulence, Detail and Roughness make it organic and Evolution makes it flow (a Grain nested in it turns it into pigment). Streaks (svertikGL): threads out from the outline, with Width and Lean. Offset makes it wider on one side (a crescent). Several Halos on one object are layers, each measured from the drawing itself. Filters dropped inside it (Grain, Ink, Blur, Displace…) apply to the halo alone, deformers dropped inside it (Spherize, Twist, Wave, Bend…) warp it as a picture (svertikGL), and Hide object leaves only the halo. It ends at a finite distance, unlike Glow, and leaves the drawing as it is, so another shape laid over it makes an eclipse. In svertikGL it measures the real distance to the outline, whatever the shape (an ellipse, a star, text); as an SVG filter it is an approximation, shorter at thin parts and corners, and its variation is plain patches
- Grain › Tone › Monochrome: grey grain (one noise for the three channels) instead of coloured
- Ink (filter): the drawing as printed or painted by hand. Mottle (patches with more and less ink, Scale across), Dry (fine gaps where the ink did not reach, of Grain size), Edge (the ink gathers along the outline, Edge width wide, as watercolour dries; with Mottle, more in some stretches than in others) and Streaks (bands and thin scratches along Angle, as a roller or a brush leaves them). It only takes ink away, so translucent drawings stacked in Multiply, each with its own seed, build up as layers of print. On the GPU in Play
- Explosion › Aim › Vector: the elements all fly the way of a vector drawn on the canvas (from Center to Towards), as far as it is long times Force, instead of away from the centre.

- ⌘/Ctrl+click on a document variable in a formula (`$name` or `scene.custom.name`), in any formula field or the formula editor, opens Document and shows that variable, its value ready to edit.

- Crack › Pattern › Polygons: the shape breaks into pieces of up to 3–8 sides, small by the impact point and larger away from it. Crack › Break › Vector, for Impact and Polygons: a break vector drawn on the canvas (two handles joined by an arrow) sets which way the break goes, how wide it opens and where it stops.

- **Corrupt** (Experimental): the edge of a drawing breaks into pixels as a damaged image does: cells near the outline appear in the palette's colours or are bitten out, in clumps, on stretches of the outline (Pixel, Reach, Amount, Coverage, Zone size, Bite, Colors, Evolution).

- Spherize › Strength goes up to 400 % (and down to −400 %): past 100 %, a sphere seen from the front, it is a lens that magnifies the middle and squeezes the rest against the edge. On the GPU too.

- Wind › Aim: with Outward the air blows out of Center, and Direction is measured from the line out of it (0 away, 90 around, 180 towards it): a blast, a whirl or a drain for Gravity, Physics, Rope and Particles, on the GPU too.

- svertikGL: **Particles on the GPU**. In Play with WebGPU, a Particles at the end of its stack whose source is one shape in plain colours is simulated in a compute shader and drawn in one draw: Count goes up to 500,000 (it was 512) at 60 fps. There a Wind before it is the air that carries them, with its gusts and eddies (Steady 0: air that only stirs), which makes smoke, dust or snow; and the object's Screen blend adds each particle's light to what is there. A particle smaller than a pixel is drawn a pixel across and as much fainter, so a cloud looks as dense at any size. As SVG, and in exports, it stays the engine's 512.
- Particles › Motion › **Aim** (Fixed, Outward): Outward measures Direction from the line out of the emitter's centre through where each particle is born, so 0 flies straight out and 90 goes around it.
- Particles › Emitter › **Hole**: the part of a circular emitter's radius where none are born, so they come from a ring.
- Wind › **Steady**: how much of the wind's mean velocity pushes. At 0 the air only stirs, with its gusts and eddies, and carries nothing away: strands pinned at a centre wriggle without leaning to one side. On the GPU too, for Rope.
- **Ends** (Draw): a round dot at the ends of every open path (its end, its start or both), in the stroke's colour or its own. After a Rope it is a head at the tip of every strand; svertikGL draws those dots on the GPU with the ropes.
- Clone › Variation › **Pivot**: the point of the drawing (a fraction of its box) that Scale and Rotation jitter leave in place. At the inner end of a line cloned around a centre: strands of different lengths and angles that all start there.
- Document → Time → **Head start** (`headStart`, seconds): the scene's simulations (Rope, Swarm, Physics, Gravity) begin as if they had already been running that long, in motion instead of as drawn; tracks and formulas stay on scene time. A Rope started within its first 10 seconds is now always simulated from time 0.
- Rope › **Pinned** (Both ends, or Start: the far end hangs free, for hair, tentacles or grass) and **Keep shape** (how hard each point is pulled back to where it was drawn: with no Gravity the strands stand as drawn and sway in a Wind).
- svertikGL: Rope runs on the GPU after a Clone of open, stroked paths (with a Wind between them, if wanted): each copy is a chain simulated in a compute shader and drawn there along its nodes, with its dashes and round caps, and edges faded by coverage (no moiré between hundreds of thin strands). Six hundred strands of 28 links keep 60 fps with the CPU slowed five times.
- svertikGL: an Arrange after a Swarm stays on the GPU (alone, or alone in a Stagger or a Range, with Resize off): each copy goes from where the simulation has it to its counterpart in the other object, and back, as Amount or the Stagger's Progress is animated, so a flock of twelve thousand can land on the letters of a word and fly off again. A Color › Field after it colours each copy by where it ends up.
- The engine no longer works out again, every frame, what an object reads of another one that has not changed (its geometry as seen from the reader, and its fingerprint): thousands of hidden copies used as a target cost nothing while they stay still.
- svertikGL: a Color › Field after a Swarm stays on the GPU: each copy is coloured in the shader by how near it is, where the simulation has it now, to the field's points (up to 8), so a flock of twelve thousand that takes the colours of what it flies around keeps 60 fps (it used to bring the simulation back to the CPU). After it, Tint, Opacity and filters.
- Instances with their own values: an object's Props are its own parameters (its own formulas read them as `props.name`, and they take a range, a step, a label and a unit as document variables do), and an instance that gives values for props its original declares draws the original made again with them. One object written once and varied per instance: the ribbon study is one ribbon and 30 instances that only change `seed` (17 kB instead of 96, at the same speed). In the inspector, an instance shows **Props of <original>**.

- Each: `element.x` and `element.y`, the centre of each element in px (the drawing's own coordinates), so a formula can measure where a copy is: `1 - smoothstep(0, 300, hypot(element.x - $fx, element.y - $fy))` is a soft falloff around a point, with no Field. On the GPU as the other element values.
- Field › **Blend**: how a Field's weight meets that of the Field before it in the stack (Normal, Add, Subtract, Multiply, Min, Max), so several Fields make one area: a circle Multiplied by a plane is half a circle, Subtract cuts a hole. A Field with nothing nested only passes its weight on to the next.
- **Arrange** effect (Motion menu): each element (Clone copy, letter, piece…) goes to where its counterpart sits in another object, the first to its first, the second to its second, from its place, turn and size to the other's. Amount plays it; nested in a Stagger the elements go one after another, in a Field as a sweep. Spare elements shrink away or grow in.
- Field › **Noise**: a soft random pattern over the whole drawing as the field's shape, with Frequency, Coverage, Speed (patches that come and go, with no formula) and Seed.
- Field › **Object**: another object of the scene as the field's shape. Full inside its outline, as it is at that moment (it may move, be hidden, be a text or a drawing), and fading over Distance outside it.
- Field › **Decay** (seconds): an element the field has left keeps its weight and loses it over that time, so a moving field leaves a wake behind it. No formulas. It remembers the frame before, as `smooth()` does: while the scene plays on or exports frame after frame; a jump in time starts it again.
- Field › **Curve**: how the weight crosses the soft edge (Smooth, as until now, Linear, Ease in/out, Expo in/out, Bounce out).

### Changed

- Document's Palette section moves to the Swatches tab
- Bones moves to the Experimental menu (hidden unless svertik → View → Experimental effects is on); scenes that use it render as before
- Random Instance with a Clone in svertikGL: the copies go to the GPU as one batch per chosen drawing (when its shapes share one paint), not a shape per copy, and a drawing of opaque outlines that touch or overlap (pixels a Taper bent) is still one batch. A grid of glyphs made of cloned pixels: from about 1 to 60 fps in Play and in the editor
- Grain › Stipple in svertikGL: the dots no longer line up in slanted rows over a large even area (a sky of stars); they fall at random
- Blur › Amount goes up to 400 px (it stopped at 100), for a soft cloud around a large shape; in svertikGL a wide blur is done in two goes, so a hard edge no longer shows through it as faint steps
- An Each whose formulas don't read the time (only `element.*`, `random()`, document variables that stay as they are) is worked out once, not every frame: while playing, the engine went over all its copies again and svertikGL built them again. A scene of 800 strokes, each trimmed its own way, went from 100 ms a frame in the engine to 1.3 ms
- svertikGL with hundreds of separate deformed strokes (a Noise, a Clone and an Each › Trim that cuts each copy its own way): it compiles one shader for all the draws of a kind where it compiled one per draw, and draws an object's many separate deformed shapes together where each was a draw of its own. A scene of 800 such strokes took 12 s to show in the editor, and again at every change; now under half a second, and 25 ms a redraw where it took 60
- Grain › Tone in svertikGL no longer draws a regular pattern of dots when the scene is shown smaller than its size: the grain is never finer than the screen's pixels
- Animated SVG and Lottie exports are several times smaller for pieces that fly and change colour (an Explosion or a Transform with a Color in a Stagger, Range or Field): a piece whose colour changes is still exported once, with keys for its colour, where each change used to start a whole new copy of the drawing; and each piece keeps only the keys the player cannot get by going straight between the others, turning about its own centre. A triangle of 549 shards went from 26 MB to 1.8 MB as animated SVG and from 51 MB to 4.4 MB as Lottie
- Explosion inside a Range, a Field, a Stagger or a Step measures its centre and its force on the whole drawing, and gives each element its own draw: the pieces used to fly from their own centres, all the same way and hardly at all.

- Clone › Object on an outline or its vertices puts each copy's Pivot on the target (its centre, by default, as before): a line pivoted at its root grows out of the outline.

- svertikGL: an object with a filter and a blend mode (Multiply, Screen…) blends its filtered picture with what is behind it, as the SVG does; it was painted as Normal.

- A filter limited to an Area (Radial or Band) no longer leaves the drawing translucent across the fade of its edge, in SVG and on the GPU.

- The boolean operations of every effect that cuts surfaces (Mask, Boolean, Damage, Crack, Voronoi, Partition, Mosaic, Radial Cut, the Glitch effects, and the bodies of Gravity and Physics) run in Rust (WebAssembly, the `i_overlay` crate), in the editor, Play and the CLI: with the CPU slowed five times a Glitch title goes from 35 to 58 fps, and Damage's cut takes less than half. The surfaces are the same; their pieces may come in another order than before, so a scene that sends each shard somewhere (Damage or Crack with Explosion) can look different. The editor now loads the kernels as it starts (Metaball's too, which it ran in TypeScript). Code of your own: `await initKernels()`.
- Play paints with svertikGL or as SVG, nothing else: the Canvas 2D renderer and Auto (which chose it for heavy frames) are gone, from the debug panel, `?renderer=` and the web player's `renderer` option. svertikGL is WebGPU only: where the browser has none it does not start (no WebGL2 fallback, `&webgl` is gone) and Play paints as SVG.
- A Color in Solid, Gradient or Palette mode nested in a Field, Range or Stagger mixes its colour in by the weight each element gets, instead of changing all at once at the edge.
- svertikGL: scenes whose shapes change every frame (Voronoi cells, traced or trimmed lines, halftones, physics pieces) paint faster. A shape made again no longer gets a new mesh and material that the GPU library has to prepare each time: the meshes of what is gone are kept for the next shapes of their kind, loose strokes go straight to their shared mesh, and round caps and joins are cut as fine as their width on screen needs. With the CPU slowed five times: a plotter study of 1,500 lines 10 → 16 fps (SVG, 13), a print study of 7,700 dots and hatches 2 → 6 (SVG, 2), an orrery 23 → 43.
- svertikGL: a Range, Field or Stagger at the end of a stack is one draw on the GPU. The engine only works out each copy's weight (a float per copy); the shader takes the nested Transform, Transform 3D, Noise, Opacity and Color › Shift from their neutral values by it, instead of the engine making every copy again each frame. Arrange too, alone or nested in them: each copy's way to its counterpart is kept per copy and Amount takes it along it.
- Range, Field and Stagger group their elements in one pass instead of scanning every shape once per element: their cost no longer grows with the square of the number of copies.
- A cleaner inspector: fields have no border and sit on a soft background, sections are set apart by a hairline with a quiet title (its chevron shows when pointed at or closed), labels are aligned to the left on one margin, document variables are rows as any other value (name, value, slider when ranged) and Document's checkboxes are the same as everywhere else. Section titles are small capitals, buttons are quiet blocks (the primary one keeps its weight), and help popups stay inside the window instead of being cut by their panel.
- An animated value's diamond has arrows on its sides, to the keyframe before and after: the playhead goes there. The diamond is now at the end of the label's column.
- Wire in the editor is painted by svertikGL, as the rest of the canvas: every shape as a line one screen pixel wide in its object's colour, with no fills, filters, masks or blending, and a batch of copies still one draw. Scenes with thousands of copies stay as fluid in Wire as out of it. Not there yet: the hatching of physics bodies and the highlight of the selected Range (both still as before where the browser has no WebGPU).
- Editing stays fluid on heavy scenes: an evaluation in which nothing changed no longer measures, compares and places again every shape it kept (570 ms → 33 ms on a study of 7,800 strokes), and svertikGL keeps a batch's shader when only its outline changes (a stroke width, a Trim, a size), making only its mesh again (364 ms → 70 ms per change on the same study).
- svertikGL: an object drawn as one batch of copies (a Clone, an Each) with Screen as its blend mode is blended by the GPU as it is drawn, each copy adding its light to what is there, instead of a full pass per object: 30 such objects went from 2 fps to 57. Its own copies now brighten each other where they cross (SVG blends the object as a whole).
- svertikGL keeps an Each as one draw in more cases: a nested Transform with Scale X / Scale Y, a nested Transform 3D on stroked drawings (strokes keep their width on stretched and tilted copies; round joins or no corners), a nested Color › Shift whose hue, saturation or lightness are formulas, a Color before the Each (copies of different colours) and Color, Opacity, Tint or Paint after it. A group whose own stack is only filters or a mask no longer sends its children's copies back to the CPU. A study of 30 ribbons of 260 lines each (fold in depth, gradient along the band, hue by formula, Grain over the group) went from 1–5 fps to 60.

## 0.0.45

### Added

- The player is driven from the page: `play()` returns (and leaves on the `<svg>` as `svg.svertik`) `play`, `pause`, `paused`, `seek`, `restart`, `time`, `duration`, `set(name, value)` for a document variable and `variables()`; `createPlayer` gains `time`, `duration`, `seek`, `setVariable` and `variables`. A scene in an `<iframe>` (the Play page) takes the same as `postMessage` messages (`{ svertik: 'seek', time }`…) and answers with its state.
- MP4 export paints its frames with svertikGL where the canvas does (the editor and Play): each frame is evaluated and drawn on the GPU as in Play, instead of drawn as an SVG and decoded as a picture, so a heavy scene exports many times faster and the video is what was on screen (GPU simulations included).
- A click on the editor's canvas while it plays stops the playback.
- When the top bar runs out of room, the effect menus take a row of their own: the first keeps the document's name in full, the file and history buttons and, at its right end, full screen and Play. In the status bar, the panel buttons stay together on one line and drop to a line below, at the left, when they don't fit.
- The editor's canvas is painted by svertikGL (where the browser has WebGPU and Play's renderer is GL), playing and paused: a heavy scene moves, scrubs and edits in the editor as fast as it plays in Play, and the performance profile measures that. Wire view and a text being typed stay in SVG.
- Play › debug panel (D) lists the effects that take the engine's time, in ms per frame, as the scene runs with the renderer it really uses (svertikGL included; what the GPU does is not in it). Copy takes it too. The editor's debug report carries its last performance profile, with the same breakdown for the canvas.
- Debug › performance profile says where the time went: each effect's part of an average frame (object › effect, ms and share), the most expensive first, and what is left for building shapes and drawing.
- svertikGL: Swarm runs on the GPU (a compute shader, with WebGPU): each copy's place and heading stay there, so a flock of twelve thousand keeps 60 fps where the CPU's managed a few thousand. After a Clone, or a Clone and an Each (every copy its own size). Not the same numbers as the engine's simulation, the same behaviour.
- The formula editor knows `$name`: coloured as a variable and completed from the document's variables.
- ƒx: `scene.mouse.moving` (0–1), how much the pointer is moving over the document: 0 when it stops or leaves. `lerp(own, scene.mouse.posX, smooth(scene.mouse.moving, 1))` follows the pointer while it moves and goes back to its own when it stops.
- Swarm › Arrive and Clumps: the elements slow down near their goal and fill a cloud around it, and fly closer together in drifting patches (denser and lighter zones).
- Swarm › Alignment, Cohesion and Range: each element heads the way its neighbours within Range do and stays with them, so the swarm turns together like a flock of starlings or a school of fish.
- ƒx: `$name` is short for `scene.custom.name` (`$orbit * cos(scene.time * $pace)`); both work. The editor inserts and copies the short form, and renaming a document variable now rewrites the formulas and texts that read it.
- Swarm (Motion): every element (Clone copy, letter, piece) travels at Speed towards the nearest of its Goals (other objects, wherever they are now), turning little by little (Turn) and wandering (Twitch); Separation keeps them apart, so they make a cloud around the goal instead of piling up on it. A simulation: it steps on from the frame before.
- Color › Mode Field: each element coloured by how near it is to other objects (Points): each gives its own colour, full at its centre and none at Radius; between several, an element takes their colours by nearness. The points are objects: move or animate them and the colours follow. Kept in svertikGL's batch (a Clone's copies).
- svertikGL: Swarm after a Clone moves the copies in the batch (the simulation is the engine's): hundreds of elements stay one draw.
- `smooth()` and `spring()` inside an Each follow per element: `spring(scene.mouse.posX, 0.2 + element.index * 0.05)` on a nested Transform makes a trail of copies, each with its own lag (before, they gave their target there).
- Play page: `?hold=<seconds>` in the address freezes the frame at that time (to compare renderers on the same frame).

### Changed

- svertikGL: a fill that is rebuilt every frame (Damage growing, pieces of an Explosion) is triangulated only when its outline is short; a long one is painted with the stencil, which costs nothing to build. The Shatter demo goes from 26 to 50 fps on a CPU 5× slower.
- svertikGL triangulates fills faster: contours far apart are not compared with each other, a convex outline is a fan and a ring a band of triangles (no ears to look for). A grid of 165 rings rebuilt every frame goes from 27 to 39 fps on a CPU 5× slower.

### Fixed

- svertikGL: a shape with a gradient or a picture for a fill and a Noise was drawn without the noise. The engine now moves its points, as it does for SVG.
- Wire view shows the outlines without the objects' filters (a Blur smeared the lines), in the editor and in Play.
- A group's stack keeps what each of its effects made, as an object's does: an effect over the group's children (Metaball, Boolean) is no longer redone on every frame when only a later effect changes (an animated Gradient after it). A scene with a Metaball at quality 200 under an animated gradient went from about 170 ms per frame to a few.
- The editor's canvas painted by svertikGL follows pan, zoom and the rulers while paused, is clipped by View → Hide outside, keeps the original and the onion skin under the drawing, and picks the copies of a Swarm simulated on the GPU where they fly.
- The canvas no longer warns of a slow render on the first redraws after it has been still (opening a scene, pressing play): they are a warm-up and are not counted.
- The performance profile no longer freezes the editor on a slow scene: the page gets a turn between frames, and a slow scene is measured at fewer frames (the run takes some twenty seconds, not minutes).
- Swarm: a single frame far ahead (a still render, a jump in the timeline) steps towards its goals; it used to wander as if it had none when they came later in the scene.
- Opening a project whose scene has something the editor doesn't know (an effect from a newer version, a wrong value) says what, instead of "That file is not a svertik project".
- `svertik info` takes a node written without a `stack` (it stopped with an error).
- svertikGL draws dashed strokes (`stroke-dasharray`); they were drawn solid.
- svertikGL: a deformer after a few separate shapes (a Clone of fewer than 16 copies, then Wave, then Color) lost the colours and thickened the copies.
- svertikGL: an object of many blended shapes (a Halftone, a Vector Grain or a Crosshatch with a blend mode) is blended as one; a pass per shape lost the GPU device and left the scene blank. Where its own shapes overlap they don't blend with each other, unlike SVG.

## 0.0.44

### Added

- svertikGL: Play (the Play page, shared links and the editor's Play) paints with the GPU where the browser has WebGPU, with three.js. It draws what the SVG renderer draws: fills, strokes, gradients, the ten filters, masks, images and the fifteen blend modes. The debug panel chooses the renderer (GL, Auto, SVG, Canvas; kept in the browser) and `?renderer=gl|auto|svg|canvas` in the address overrides it; without WebGPU it starts on Auto. The editor's canvas and every export stay on the CPU engine and SVG.
- svertikGL keeps thousands of copies on the GPU as one draw: a Clone (Grid, Radial, Linear, Object; of one shape, of text or of a group, up to 16 drawings) with its copies moving each frame; Each with Transform, Noise, Color, Opacity and Shape inside; Color, Opacity, Tint and Paint after them; and the ten point deformers (Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Shear, Compress, Perspective) after a Clone, an Each or on a shape of its own. Event › Sound works on them. What it can't keep (a Gradient or Image Fill after a Clone, copies of unequal opacity, more than 16 drawings) is drawn copy by copy, as before: slower, not different.
- Export › Web (.zip) carries a link preview: it asks for the page's address (optional, remembered), saves the current frame as preview.jpg (1200 × 630) and writes the Open Graph and Twitter tags, with the scene's name as the page title.

### Changed

- Faster formulas: each one is compiled once (not walked on every read), and Each's per-element formulas inherit the scene's context instead of copying it; colours are parsed once. About 15 % off a scene with hundreds of per-element formulas.
- A Voronoi or Partition with no Drift is worked out once, not on every frame (its Time followed the clock even when it moved nothing).
- A Transform or Transform 3D at the end of a stack (one or several in a row) runs apart from the effects before it: animating it no longer redoes them (a turning Clone grid is cloned once).
- Event › Appear, Disappear and Color no longer redo the past while playing: a frame's look is kept the first time playback reaches it (it was kept only when the clock landed exactly on a frame, which a player's rarely does). A scene with thousands of copies and an Event plays again.
- Each and Event number their elements in one pass (it was one pass per element).
- A Transform or Transform 3D at the end of a stack still runs apart when filters or a mask come after it (they don't touch the geometry): a turning object with a Shadow no longer redoes its stack each frame.
- The player takes a node written without a `stack` as one with none (it stopped at start; validation already accepted it).
- Clone's copies get their points only when something reads them: a renderer that draws them as instances, or their bounds, doesn't build thousands of outlines each frame of an animated Clone.
- The player's automatic renderer also paints on the canvas when a frame has many segments (2,000 or more), not only many shapes: a few hundred long, detailed lines no longer go through the DOM.

### Fixed

- Sound waits for the first click, tap or key on the page (browsers keep audio off until then) instead of asking on every note; Play says "Click or tap to hear the sound" meanwhile. No more "AudioContext was not allowed to start" floods in scenes that sound on hover.
- Touch screens: a scene whose formulas follow the pointer (`scene.mouse.posX`, `fracX`, `velX`, `inside`…) takes the finger (`touch-action: none`), instead of the page scrolling or zooming and cancelling the pointer mid-drag.

## 0.0.43

### Changed

- Noise keeps its tables by seed instead of rebuilding them every frame: a Clone of many noisy copies evaluates about 40 % faster.
- Noise uses half as many points (about 8 segments per wave; it moves the control points too, so curves stay smooth): lighter scenes with many noisy copies.
- Event › Color hears the stroke of a line with no fill.
- Faster Noise and Spherize: Noise cuts the drawing according to its Frequency (a slow noise needs far fewer points), and Spherize only cuts what falls inside its circle. Lighter to compute and to paint; a hand-drawn ring of 90 noisy loops goes from 33,000 to 6,000 segments.
- Metaball › Reach is now the gap at which two elements start to touch (before, they touched only across half of it, so it fell short). Saved scenes with Metaball look more melted: halve their Reach to keep the previous look. Presets and demos keep their look.

### Added

- Export › Web (.zip) (`export web`): the scene as a folder for any web server (the Play page as index.html, scene.json and the engine chunks, sound included).
- Formulas: `exp(x)` and `hypot(x, y, …)` (a distance: `hypot(dx, dy)`).
- `scene.mouse.rightClicks` and `scene.mouse.rightDownMs`: the right button counts its clicks and how long it is held, like the primary one (`clicks`, `downMs`). A scene that reads them keeps the browser's menu away in Play.
- Expand (Deform): moves the outline of each filled shape outwards (round corners) or inwards with a positive or negative Amount, following its real outline, holes included.
- Feather › Mode Contour, the new default: the soft edge follows the real outline (a Metaball's necks, any blob), in Bands outlines more and more transparent; still vectors, no raster filter. Radial is the previous one, lighter for hundreds of round copies. Either way each separate piece fades on its own, so Feather no longer zooms a Metaball.
- Event › Trigger Appear, Disappear and Color: fires for an element when it shows up, goes away or changes colour, as the effects before it leave it. No formula: a dot that a tide reaches, or a cell a wave lights up, plays a Sound or pops, without any physics.

### Fixed

- Play: the sound button no longer shows for scenes without sound.
- ƒx on angles and on the object's own values: an effect's angle (Transform › Rotation, Clone's angles, Fill angle…) and the object's Rotation, Scale and Opacity can be turned into a formula from their field, e.g. Rotation `scene.time * 90` spins a quarter turn per second. The engine took them already; the inspector had no ƒx button for them.
- Filters (Blur, Glow, Shadow…) and masks on an object whose id has a space work: the reference to them broke and they were left off.
- Mask › Luminance keeps the filters of the shapes it is made of: a blurred shape gives a soft mask (a fade to transparent), instead of a hard edge.
- A filter on a thick stroke no longer cuts its blur or glow straight: its area now counts the stroke's width.
- Opening a scene with layers shows the Layers panel, open, also with one or two layers (it was only with more than two).
- Dragging inside the box of the selection moves it even where nothing is drawn (between the copies of a Clone grid, between two selected objects), instead of starting a selection rectangle; ⇧ still draws one.

## 0.0.42

### Changed

- Stack: what you drag goes along under the pointer, whole and opaque: an object with its effects and children, an effect with the ones nested in it. It stays dimmed in its place meanwhile, and the rows open room for it where it would land, before you let go.
- Text: double-click a text's T icon in the Stack to type into it. With the Text tool, the pointer over a text turns into the text cursor, and a click edits it with the caret right there (instead of drawing a new text on top).
- A new text starts empty, left-aligned at the point where it was clicked, and you type into it right away (no more "svertik" placeholder); left empty, it goes away. Clicking with the Text tool on an empty spot does it.
- Grain › Mode Stipple: dotted dust, clean dots of Size in the drawing's colour, denser where it is more opaque; Curve sets how quickly they thin out. With Blur before it, an edge turns into dust that thins out; animate Seed with scene.frame for grain that boils. A filter, so it stays light however dense.
- Grain's Tone mode is visible now: its noise reaches its full range (the same Amount gives much more grain than before; the risograph recipe and the demo use less).
- The document resizes on the canvas: Document › Resize document shows handles on its frame until a click elsewhere (or Escape); drag its corners or edges (the opposite edge and the drawing stay put; ⌥ from its centre; ⇧ on a corner keeps its proportions), with its size beside the pointer.
- Dragging on a shape inside a selected group (or several selected groups) moves the whole selection, instead of picking that shape; a click without moving still picks it.
- After clicking a row of the Stack, the arrow keys move the selection on the canvas (reached with the keyboard, the Stack keeps them to walk its rows).
- Buttons keep their label on one line; rows of buttons that run out of room wrap the buttons instead (Document › Resize document and Fit to drawing broke into two lines in Spanish).
- Export › PNG asks its scale: 1× (one pixel per document pixel, for grain and pixel art), 2× or 4×, showing the size it gives, and, when the scene has a background colour, Transparent background to leave it out; the last choices are offered next.
- Tool letters: T text, P path, O ellipse, L line, R rectangle (with nothing selected; with a selection R still randomizes). They show in the tools' tooltips and in the shortcuts list.

## 0.0.41

### Added

- Values from 0 to 1 (or −1 to 1) show and are typed as percentages in the inspector: Roundness 0.5 reads 50 %, typing 50 or 50% stores 0.5. Only the display: scenes, formulas and code keep 0–1. The object's Opacity too, and places given as fractions of the box (Center, Pivot, Clone's Spacing and Jitter…): a centre reads X 50 % Y 50 %.
- ƒx: `50%` is 0.5, so a formula can write the same as the field shows (`lerp(20%, 80%, t)`, `1 - 25%`). Followed by a value, `%` is still the remainder (`scene.time % 2`). Turning a percentage field into a formula starts it as its percentage.

### Fixed

- In the formula editor, typing no longer sends the caret to the end of the line.
- Document: the button that swaps width and height stays beside the fields at any panel width.
- Number fields with a long unit (px/s) grow to fit it, so the value isn't cut (Event's Threshold and Full).
- The sound button sits at the end of the time controls, apart from them, and no longer looks lit all the time.

## 0.0.40

### Added

- Event (Effect): applies its nested effects to an element when something happens to it, for Decay seconds. Trigger Impact: a body of the Gravity or Physics before it hits something at Threshold px/s or more; nested formulas read event.strength, event.age and event.speed (a Color that flashes, a Transform that squashes).
- Sound (Effect, inside an Event): a note per event with Tone.js, loaded only by scenes that have one. Materials Wood, Metal, Paper, Glass and Drum, or Custom: a patch describing a Tone.js instrument and its effects as data (never run as code), edited in the formula editor, which checks it and lists what it accepts. Louder for harder hits, lower for larger elements, panned where it happened. Plays in the editor while playing and in Play, with a mute button in the time controls and in Play (remembered); the MP4 export carries it as an AAC sound track, rendered offline with the same instruments (whatever the mute button says).
- Physics records its hits (when, how hard, where) per body, for Event.
- Document › Sound › Volume (`volume`, 0–1): the scene's master volume for its sounds; a composition's multiplies the Sounds inside it.

## 0.0.39

### Added

- Partition: Drift, Speed and Time. The cuts are laid out once and each slides and turns a little with smooth noise, so the pieces breathe without reorganising and keep their element numbers (a frame of the poster study: 3 ms, at most 3 px of movement per frame).

### Changed

- Gravity runs in Physics' live world: it steps forward from the previous frame instead of replaying the fall from the start, so what it drops can change while it falls (Noise, Partition Drift, an animated shape) and a long fall costs the same at second 60 as at second 1. Same floor (Document or Object, Floor rotation) and guide; new Rest after; with Document → Walls the document's edges hold its bodies. Rigid bodies and Simplify heavy input are gone (a live world needs neither). Falls look a little different from before (bodies tumble on slopes), and seeking far ahead simulates up to there once.
- Pin on rigid shapes: held fully (Strength 1, two or more Points or a Region) the body is fixed, by one Point it hangs from it, in the rigid simulation (no longer as particles): a poster of 56 letters held and released one by one runs at 8 ms per frame instead of 25. When an element's Pin lets go (or goes to Strength 0) its points are free from that moment; before, they stayed held until every Pin of the world was gone, and then everything dropped at once.
- Physics: a Pin Region (or any object a body depends on) is honoured from the first frame of a fixed-time evaluation (the world restarts when a later pass of the same evaluation brings the full input); Crosshatch lines collide as bodies; what is drawn relative to a body (Crosshatch, Image Fill) follows it.
- Clone › Inside per piece follows animated pieces smoothly: the side is picked as a random direction (the side facing it), and in convex pieces the size and place of a fitted copy are solved exactly (the centre nearest the piece's when several fit), so copies no longer jump between frames. Partition's cuts at rest differ from 0.0.38 for the same seed.
- The recent scenes submenu lines up in columns (name, when, unsaved), names ending in "…" when long.
- Copy is an icon in the bar of the notes, code, formula and text ƒx panels, instead of a button over the text.

## 0.0.38

### Added

- Partition (Deform): cuts each filled shape into pieces with straight, slightly tilted cuts (Pieces, Tilt, Gap, Balance, Seed); each piece is an element.
- Clone › Object › Inside: Per piece (one copy per piece of the object: Partition, Voronoi, Mosaic pieces…), Anchor Center or Edge (resting on a side picked at random, its top pointing into the piece), Orient for centred copies (Upright, Random, or Side: parallel to a side of the piece), Fit (each copy as large as its outline fits, Margin from every edge; a centred one moves to where it fits largest) and Share (some pieces left empty). Fit and Margin also work for the usual random points.

### Changed

- A scene without its own length (no timeline yet) lasts 10 seconds instead of 3: new scenes, the timeline, playback and exports (`DEFAULT_DURATION` in the engine).

## 0.0.37

### Added

- Each: `element.span`, the grid cells a Clone copy covers along each side (2 for a copy packed 2×2, 1 otherwise), so a formula can treat big copies apart, e.g. keep a gap the same width in big and small ones.
- Gravity: Floor, on the document's bottom edge by default (inside a composition, its own document's); Floor Object is the old Floor position, in fractions of the object's box. The canvas guide sits there too; dragging it switches to Object.
- Gravity: Simplify heavy input (on by default). Off, Gravity keeps full detail and collisions over 512 paths, however slow it gets.
- Effects that hit a limit show it on their row in the stack (an amber "!" with the reason) and at the top of their inspector, for as long as it lasts: Gravity over 512 paths.
- Physics: Rest after (seconds, off by default). Once nothing has pushed the world for that long (a click, a drag, a sweep or a new body wakes it), it is held as it is: a pile that never quite stops shaking comes to rest and costs nothing per frame. Over its last second the whole world slows down to that stop (no freeze mid-motion). The same after a seek.
- Stack: below the last row of a list, moving the pointer left takes a dragged effect out level by level: out of its container, then out of the last object of a group, to the end of the group's stack.

### Changed

- Export moved into the svertik menu (Export ▸, right after saving: SVG, PNG, MP4, animated SVG, Lottie and Copy JSON, with the hidden-layers note); the top bar has room for the effect menus. Play keeps only its icon when the bar runs out of room, instead of dropping to a second row.
- Calmer piles in Physics and Gravity's collisions: each step corrects a fifth of a contact's overlap instead of four fifths, so a tall stack no longer boils (in a pile of 84 halves the typical piece moved 2.8 px per frame at rest; now 0.5).
- Gravity on a group drops every object in it as its own body (and every Clone copy, as in Physics): copies of two Clones no longer pair up, and objects without a Clone no longer fall together. Over 512 paths each body is simplified to its box, instead of everything becoming one block. Demos keep the old floor (Floor Object).
- Dragging effects in the stack: the drop line is drawn at the level the effect will have, starting with a small ring; the dragged row dims; an effect that can't take children only splits in a top and a bottom half (no red outline in the middle); under an open container the line means first inside it, where it is drawn; a drop that changes nothing draws no line.
- A composition whose scene is Infinite no longer stops at its duration with Playback Hold: it has no last frame, so its clock keeps running (Loop and Ping-pong still wrap). A composition made from an Infinite scene is Infinite too.
- Release composition keeps everything as it is when the composition's clock is the scene's (Time = scene.time, nothing remapped, and it never wraps or stops before the scene does): its formulas, tracks and scene variables move out unchanged. Only a remapped clock is still baked into keys, and the notice says when formulas became keys.
- The composition's buttons sit in the field column, one line each; Follow scene time is greyed out while it already follows it.

### Fixed

- Release composition failed (the composition's scene couldn't be copied) and did nothing.
- Creating a composition gives its scene a copy of the scene variables (`custom`): formulas inside that read `scene.custom.*` used to fall back to their fallbacks (a procedural scene went still).

## 0.0.36

### Added

- Clone copies drawn as `<use>`: a copy that is only moved, turned or scaled as a whole after the Clone (Each › Transform, placement) is drawn in Play and on the editor canvas as a `<use>` of its source outline with its matrix, the outline once in `<defs>`. Per frame only the matrices change (a grid of 112 patterned halves: 781 KB of SVG per frame down to 50 KB). Copies bent afterwards, painted with gradients or images, or stroked and scaled, stay paths; the drawing is the same. `toSVG(…, { instances: true })` writes it too; files keep paths by default.
- Transform: Scale X and Scale Y, along the drawing's own axes before Rotation (−1 mirrors; animated 1 → −1 it turns over like a card).

### Changed

- Faster frames: the scene copy each frame shares the points of Path shapes instead of copying them twice (they were a fifth of the frame in a scene with patterns).

## 0.0.35

### Added

- Experimental effects menu: Cloth, Wind, Rope, Spirograph, Flow Field and Vector Grain, effects still being tried (a frame can take tens of ms, or they can behave oddly). Hidden unless svertik → View → Experimental effects is on (off by default, remembered in this browser), in the top bar and in the command line; scenes that use them render as ever. `menuOf` and the reference say Experimental. The effect count (svertik menu, README, website) leaves them out: 86.
- Icons for Cloth and Wind, and for the Experimental menu; a test checks that every effect has one.

### Changed

- View is now a submenu of the svertik menu (it was a button in the status bar).
- The time scrubber's handle is bigger (8 px, 10 px while in use).
- The effect menus no longer end with "Search all effects…": the command line (/) is still there.

### Fixed

- Cloth over a Solid left of the origin no longer fails ("Invalid typed array length"), and drapes over one that lies wholly left of and above it.
- A body with its own filter (an Inner Shadow on a bone, say) moved by Physics keeps the filter where it is now: it was left where the body started and clipped it away.

## 0.0.34

### Added

- Cloth (Motion): the drawing becomes a sheet of cloth for the next Gravity or Physics. A 2.5D mesh (Resolution cells along its longer side, each node with a depth) that resists stretching (Stiffness) and bending (Bending) and folds towards and away from the viewer, so it hangs, sways and flaps. Everything drawn on it is carried by the mesh; touching shapes are one sheet (a group of stripes makes a striped flag). Depth adds perspective to the folds; optional Shade darkens and lightens them. It collides with floors, Walls and the other bodies of its world, drapes over Solids as volumes (a circle is a sphere), and Weight sets how heavy it is against them. Drag & throw and Click push work on it.
- Pin (Motion): holds points of the drawing while the simulation moves the rest. Several Points (added, removed and moved on the canvas), Regions (closed contours of other objects) and Path ends, all at once. Anchor Scene keeps them where they started; Object makes them follow another, animated object. Strength below 1 hangs them on a spring. Works on Soft Body, Cloth and rigid bodies (one point is a hinge, two fix it).
- Wind (Motion): a shared air field for Gravity, Physics and Rope: Direction and Speed, Gusts (Gust rate), Turbulence in travelling eddies of Eddy size, and Catch (how fast things take the air's speed). Fibres, outlines, ropes and cloth catch it across their surface; rigid bodies are dragged at their centre. Several Winds add up; deterministic by Seed.
- New parameter type `points` (a list of `[x, y]`), edited in the inspector and on the canvas.
- MP4 export of an Infinite scene asks first how long the video is (slider and seconds, never less than the duration), so a simulation can run on past the timeline.

### Changed

- Rope no longer has its own `wind` and `seed`: put a Wind before it. The Wires demo does.
- Soft Body no longer has `pins` (Pin fibers): use a Pin with Path ends.

### Fixed

- PNG renders no longer abort on a filter whose whole region lies off the canvas (cloth fallen far below the page).

## 0.0.33

### Added

- Inner Shadow (Filters): a blurred, shifted shadow cast inwards from the edges, kept inside the drawing. It follows the contour, so the neck of a Metaball, dents and the crease between two touching shapes shade too, which a gradient (relative to the box) cannot do. Offset, Blur, Color and Opacity; stack several for volume and coloured rims lit from different sides. Presets Soft, Rim and Inset, and its own icon.

### Fixed

- Play page (`play.html`): the scene's background fills the whole page, so a dark scene no longer sits in a grey frame (0.0.33-fix1).
- The side panel's resize band now shows above the stack's object rows while dragging.
- A scene whose objects leave out an empty `stack` no longer fails to render when it uses formulas ("items is not iterable").

## 0.0.32

### Added

- Motion path: the selected object's trajectory on the canvas (View → Motion path, on by default), a dot per frame (their spacing shows the speed) and a square per key. Drag a key to change where the object is at that time (⇧ keeps one axis); click it to take the playhead there.
- Curved paths: position is one track, `"param": "position"` with `[x, y]` keys, whose path between keys is a Bézier as in After Effects. The easing says how far along the curve it is, by length (linear = constant speed along it). Each key has handles on the canvas: dragged they stay opposite, with Alt each one goes its own way; Alt-click a key for a corner or back to a smooth curve. Stored as `in`/`out` tangents on the key (absent = automatic). The Position ◇ and Key here create it; separate x/y tracks still work.
- Orient along path: `"orient": true` on a position track turns the object to face where it is going, its own rotation added on top (inspector → Motion path → Orient).
- Join X and Y / Separate X and Y in the inspector: an older animation with separate x/y tracks becomes one path (keys as corners, so it moves the same), or a path goes back to one track per axis with its own easing.
- Timeline: each object has a colour (a palette of five that repeats) for its keys, the line between them, its bar and the edge of its name; an object is a header band with its tracks under it, names as in the inspector (Position, Rotation…). The easing curve of a segment shows on hover; hold segments are dotted, and after the last key a faint line shows the value staying. Click an object's row to select it; its bar selects all its keys and moves them together when dragged. The ruler has short ticks.
- Random Instance (Utils → Random Instance): an instance with several targets; its first Clone gives each copy one of them at random, reproducible by the seed. As a Mouse Instance source, each birth picks its own.
- Trim: Close joins each trimmed path's end back to its start.
- Canvas: dragging on empty canvas selects the whole visible objects inside the box.
- Player: `hold()` freezes the frame on screen (clock, physics and pointer) and `resume()` goes on from the same time; `held()` tells whether it is frozen.

- Custom animation curves: the curve popover of a timeline segment has a box at the top with the curve and its two Bézier handles to drag (value may overshoot); it starts from the named curve and becomes Custom, one undo step per drag. Stored as in CSS, `"ease": "cubic-bezier(x1, y1, x2, y2)"`, also for agents and hand-written scenes.
- Opacity in the colour picker: an opacity bar under the hue and a percentage beside the hex, in every colour field and Paint's solid colour. A translucent colour is stored as `#rrggbbaa` (opaque ones stay `#rrggbb`); swatches keep the opacity and change only the hue, and palette swaps keep it too. Palette entries and gradient stops (they have their own Opacity) stay opaque.
- Scene background: `background` on the scene (Document → Background; None = transparent, translucent colours allowed). It is part of the scene: the canvas, Play (the whole stage, bands included) and every export (SVG, PNG, frames, MP4, animated SVG, Lottie) show it, so a background no longer needs a rectangle. It replaces the editor-only canvas colour; projects and links that had one get it as their background when opened. The CLI's `--background` overrides it.
- svertikJS (`@svertik/js`): scenes written in JavaScript instead of JSON. Objects chain their effects (`ellipse('dots').clone({…}).spherize({…})`), tweens use `.to()`, `.from()` and `.fromTo()` with duration, delay, ease names like `power2.out`, repeat and yoyo, `fx` writes formulas and `expose` adds a variable with a label and a range. Factories, chain methods and parameter types come from the engine's effects and shapes. `pnpm svertik render scene.ts` (also `.js`, `.mjs`) runs a script and renders the scene it exports.
- The code panel's JS tab shows the scene in svertikJS and applies what you write there, as the JSON tab does (warnings included). Objects keep their names; ids nothing points at become readable, taken from the names. Copy JS still gives the self-contained snippet for a web page.
- Prettier button in the JS tab: shows the code formatted by Prettier (loaded the first time it is used; remembered in this browser).

### Fixed

- Effect preset thumbnails keep the objects the previewed one references (hidden masters, targets).

## 0.0.31

### Added

- No colour for fill or stroke: the rail's Fill and Stroke swatches offer None (a white square crossed by a red line) beside white, greys and black. It turns the selection's fill or stroke off, keeping its colour for when a colour is picked again; without a selection, new primitives come without it.
- Swap fill and stroke: arrows between the rail's Fill and Stroke, or ⇧X as in Illustrator. Colours and which one is on swap, on the selection or for new primitives.
- svertik menu › Copy for AI agent: copies the scene with a ready prompt (what svertik is, links to the engine guide and the effect reference) for any AI agent — a chat, Claude Code, Cursor… Write the request at the end; paste the agent's answer back into the editor (anywhere but a text field) and the scene in it is applied as one undo step, even with words around a JSON code block. A scene that doesn't validate is reported instead. Without scene notes, the prompt asks the agent to ask first what the scene is for, and to keep the answer as notes. The prompt says what is selected (so "this" in a request means it); long embedded data (imported SVG markup, images) goes as short `svertik:kept:N` stand-ins that are put back when the answer is pasted; and when the answer doesn't validate, a message asking the agent to fix it is put in the clipboard.

### Fixed

- Wave Lines: a line that crosses areas of different colours changes colour where the drawing below does (it took the colour of its first point for all its length).

## 0.0.30

### Added

- Presets for the generator primitives Random wave (Noise, Sine, Square, Triangle, Saw, Calm, Racing, Jagged) and Random bars (Equalizer, Barcode, Skyline, Fine, Reflection), as live thumbnails above their values; they keep the object's size, style, seed and clock. Weave got presets back (Tight, Basket, Loose, Lace, Breathing): they show on crossing linework.

### Changed

- Draw › Wave is called Random wave again, beside Random bars, so it isn't mistaken for Deform › Wave. Saved scenes are unchanged (`randomwave`).

### Fixed

- A scene whose only formulas were on an object's position, scale, rotation or opacity drew them unresolved (the object vanished): the engine now counts those formulas too.
- Utils → Tracer draws the trail in the object's own colour (its fill, else its stroke), not the line's near-white default that vanished on a light canvas.
- Vector Grain, Halftone and Crosshatch presets read on any colour (Vector Grain's replace the drawing with its stipple; Crosshatch's no longer invert, so dark objects get lines too).

## 0.0.29

### Added

- Envelope and Perspective are edited on a picture in the panel: the box at rest, the warped grid the effect makes (Envelope's control net too) and its points to drag (⇧ locks an axis, double-click resets one, Alt+click sets a key; animated points turn into diamonds, filled where there is a key). The canvas handles of every point parameter (centres, Envelope and Perspective points…) do the same: diamonds when animated, Alt+click for a key. Their numbers are one click away (Show values).
- Presets for effects, as live thumbnails: selecting one of 57 effects (deformers, glitches, generators, colour and finish, Particles…) shows a few ready looks above its parameters, drawn on the selected object itself. Hover one to see it move (presets with motion animate); click to apply it. A preset sets its values and puts the rest back to their defaults, keeping where the effect sits and what it is linked to (centres, targets, the clock, seeds); the one the effect matches is marked. They are ordinary values afterwards: tweak away. Particles' motion presets joined them. View › Show presets hides them (on by default).

## 0.0.28

### Added

- Rigid Body › Pin: holds one point of the body where it is (Point, fractions of its box; Bones' Start by default), so it turns about it like a hinge: a pendulum, a door, arms rooted at their base. Contacts turn a pinned body instead of shifting it.
- Wire in the players (Play, shared links, the embedded player) shows Bones' chains too, as the editor does. The evaluated document gives them as `doc.guides()`.

### Fixed

- Bones' guides in Wire follow the body when Physics (or any effect of a group above) moves or turns it.
- Physics restarted its world on every frame when a body's shape was animated (Bones, Wave, a formula on its size…), so animated bodies never collided: it now goes on, swapping in the new shapes.
- In a widened side panel, labels get a wider column (no more "Acceleratio / n") and sliders, dropdowns and formulas take the room.

## 0.0.27

### Added

- Bones: each bone has its own length (Length 1–6, in the Chain group; relative to the others, sharing the Start–End distance), so joints go where they are needed. IK takes the lengths into account.
- Bones on the canvas: with the effect selected, its chain is an actuator and each joint a handle that turns the bone ending there (⇧ snaps to 15°). In Wire, every object's bones show at the playhead, formulas resolved.

### Changed

- Bones bends each joint round an arc tangent to both bones, like Bend: the thickness is kept, the inner side compresses instead of folding over and the outer side stays round. Smooth sets how long the arc is. Saved scenes keep their angles, but their joints now look like this.
- The version and the number of modifiers moved from the status bar to the end of the svertik menu, so the status bar keeps to one line.

### Fixed

- Actuators and guides froze while playing when their values were animated (every frame cancelled the pending redraw); they now follow playback.

## 0.0.26

### Added

- `scene.object.<name>.<value>` in formulas: read any other object of the scene by its system name, made from its display name ("Esféra Roja copia" → `esfera_roja_copia`): its placement, opacity, shape values, props, and its effects by name, nested (`scene.object.esfera.grid.each.transform.rotation`). Formulas that read each other across objects resolve in passes; renaming an object or an effect rewrites the formulas that use it, in the same undo step.
- The Console, in place of Debug (status bar → Console): a shell like a browser's. Type an expression and see its value at the current time; the editor's errors and warnings and the stopwatch's measurement come in the same stream. Pin expressions to keep them live on top while the scene plays; ↑/↓ for history; text zoom. Commands: `play()`, `pause()`, `stop()`, `goto(s)`, `frame(n)`, `select(name)`, `set(name.value, n)`, `seed(n?)`, `undo()`, `redo()`, `objects()`, `pin()`, `unpin()`, `clear()`, `help()`. It docks below the canvas or as a column on the right.
- Suggestions while writing formulas, in the console and the formula editor: after `scene.`, `scene.object.` (objects, then their values and effects), `this.`, `element.` inside Each, and functions. ↑/↓, Tab or Enter, Escape; Ctrl+Space asks for them. Inside a call, parameter help shows its signature with the argument being written (`clamp(x, min, max)`, `scene.countDown(seconds)`).

### Changed

- The side panel (Stack, Document) can be made wider or narrower by dragging its left edge; double-click for the usual width. The browser remembers it.
- Notes can dock on the right too, sharing the column with the Console.

### Fixed

- An object whose position, scale, rotation or opacity holds a formula showed empty fields in the inspector: it now shows the formula (a click opens it in the formula editor, ƒx turns it back into a number), and dragging the label no longer overwrites it.
- The console colours its commands and their arguments as such, not as unknown names; suggestions follow the console's text zoom.

## 0.0.25

### Added

- The formula editor: every ƒx field (parameters, document variables, props, Each › Shape values) shows its formula on one line, and a click opens it large below the canvas to write it over several lines; turning a field into a formula opens it there directly, ready to type. Its title says where it is (Object › Effect › field). It edits that field live, shows whether it is valid, takes names from the ƒx reference, and Escape goes back to the field. Formulas can now be up to 4096 characters.
- Formulas are coloured in the formula editor: functions, variable chains (`scene.mouse.posX`, `element.random`, `this.radius`), numbers, operators, brackets by how deeply they nest, and a wavy underline under names the language doesn't know.

## 0.0.24

### Added

- `scene.device.tiltX`, `scene.device.tiltY` and `scene.device.active` in formulas: how a phone or tablet is tilted in Play (−1…1 from how it was held, following the screen's orientation), and whether a motion sensor is feeding them. iOS asks for permission on the first tap. The ƒx reference lists them under Device. Example: a grid of eyes that look where you tip the phone, the mouse on a computer.

### Changed

- A scene opened from a file without a name takes the file's name (without .json) instead of "untitled".
- Projects are .json files only: the old .svrtk extension is no longer offered or recognised by the editor and the CLI (the soft body sample is now `demos/softbody-material.json`).

## 0.0.23

### Changed

- Faster scenes driven by the pointer or by formulas: an effect that reads another object (a Clone placed inside a hidden shape) is no longer redone every frame while that object stays the same; Network finds where each link leaves its node exactly instead of sampling, and keeps only the nearest neighbours instead of sorting them all; Play only rewrites the paths that changed. A dense 8-layer network ring under a hover lens went from about 196 ms to 27 ms per frame.

- Opening a scene with more than two layers (a file, a demo, a link, a recent one) shows the Layers panel, open; your saved preference for other scenes stays as it was.

### Fixed

- A hidden object's row in the Stack no longer lets the rows scrolling under it show through when it sticks to the top; only its contents are dimmed, and its eye stays clear.

## 0.0.22

### Changed

- Resizing a primitive on the canvas changes its size values (width, height, radius, size, a Path's points…) instead of its scale, so formulas that read them keep working (a Donut's `this.radius - 50` stays a 50 px ring). It grows around the pivot from a corner, or from the opposite side from an edge; the label by the pointer shows its size. Shapes sized by one value still stretch when pulled on one axis; several objects, groups and imported SVGs still scale. Scale stays in the inspector.

## 0.0.21

### Added

- `this.name` in formulas: read another value of the same object or effect, e.g. a Donut's Inner as `this.radius - 50` keeps the ring 50 px wide. It reads shape parameters (also those left at their default), placement, opacity and an effect's own parameters; formulas that read each other resolve in order, cycles use their fallback. The ƒx reference lists the `this.*` names of the selection.
- **Values for formulas** in an effect's Info tab and in an object's inspector: every `this.name` it can read, with its label and current value (also defaults); a click copies the reference.

## 0.0.20

### Added

- **Recent** on the start screen: the scenes you changed in any tab, kept in the browser (IndexedDB) so they survive closing it, with when and whether they were saved to a file. Opening one goes on with the same entry; the twelve newest are kept. Also in svertik menu → **Open recent**, which asks about unsaved changes first.

### Changed

- Dropdowns keep their choice on one line, cut with an ellipsis when it is longer than the field. Spanish: "Documento actual" for the document's palette.

## 0.0.19

### Added

- The editor in Spanish: menus, panels, notices, the tour, Play and the help of every effect. It follows the browser's language, and svertik menu → Language switches it (remembered in the browser). Effect and parameter names stay in English, as in the docs and the scene JSON.

## 0.0.18

### Changed

- Physics is about four times faster on scenes with many bodies and no collisions between them (a 2,500-piece confetti poster: ~42 → ~11 ms per frame). Bodies that cannot touch anything are no longer placed every step, and the input's outlines are hashed once instead of on every frame.

## 0.0.17

### Added

- **Physics → Hover push** (`push`, px): in Play the pointer sweeps the bodies it passes near, without clicking; they go along with it and aside, and Air drag stops them. With Body collisions off it handles a couple of thousand pieces.

## 0.0.16

### Added

- **Document → Seed generator → On load** (`seedOnLoad`): Play draws a new seed every time the scene loads, so a generative piece comes out different on each visit. The editor and exports keep the stored seed.

## 0.0.15

### Added

- **Document → Fit → Adapt** (`fullViewport: "adapt"`): in Play the document takes the screen's shape around its centre, so `scene.width`/`height` and the physics walls follow the screen. **Content** (on by default) scales the content to fit; off, it keeps its size in the middle.
- **Document → Walls** (`physicsBounds`): the document's edges are walls for every Physics in the scene (with Adapt, the screen's edges). No more hidden rectangles to keep bodies in.

## 0.0.14

### Added

- Editor tour: the first time a scene is open, a few cards point at the canvas, tools, effects, stack, properties, document, timeline, Play and Export. Esc skips it, arrows move between steps, and **Take the tour** in the svertik menu brings it back.

## 0.0.13

### Added

- Link previews: a short link pasted in a chat app or a social site shows a card with the scene's name and a picture of the frame it was shared from (1200 × 630). Share draws the card and uploads it with the scene; the link's first picture stays.

## 0.0.12

### Added

- **Share link** in the svertik menu and in Export, besides Play's share button. A link shared from the editor opens the scene in the editor (`link.svertik.com/e/<id>`); one shared from Play opens it in Play (`link.svertik.com/<id>`). Both point to the same stored scene.

## 0.0.11

### Changed

- The editor no longer writes the scene into the address bar (`#s=…`). Your work is kept for the tab in session storage instead: it survives a reload and a duplicated tab gets a copy. Links (`#s=`, `#p=`, short links) still open, and leave the address bar once read. To pass a scene on, use Share.

## 0.0.10

### Added

- Short share links: in the hosted editor, Share stores the scene at `link.svertik.com` and copies a short link (`link.svertik.com/<id>`) that opens it in Play. The same scene always gets the same link, and scenes too big for a URL can now be shared too. The service is `apps/link`, a single PHP file that anyone can host; the editor uses it when built with `VITE_SHARE_URL`, and otherwise (or if the service cannot be reached) puts the scene in the link as before.
- Pack works on several selected objects in one step, and undoes in one step.
- Scenes are renamed in their own toolbar strip.

### Fixed

- Document controls no longer overlap the toolbar menus, and the document toolbar shows simpler metadata.

## 0.0.9

### Added

- Perspective shows a 4 × 4 grid through its quad on the canvas, mapped with the effect's own homography, as a reference for the receding lines.
- **Each** effect (Effect menu), like Step: the effects nested in it apply to every element separately, with formulas that read `element.index`, `count`, `row`, `column`, `u`, `v`, `distance` (0 at the centre, 1 for the furthest) and `random`. A **Shape** inside it rebuilds each Clone copy with other values for the shape's own parameters (Inner = `19 * (1 - element.distance)` closes the holes of a donut grid towards the edges).

### Changed

- Effect menus regrouped by purpose: Deform (now also Crack, Radial Cut, Damage, Mosaic, Voronoi, Boolean, Metaball), Repeat (Clone, Mirror, Fractal, Particles), Draw (tone to marks and new lines: Halftone, Wave Lines, Vector Grain, Crosshatch, Dithering, Contour, Pixelate, Flow Field, Network, Weave, String Art, Spirograph, Connect, Trace, Random Wave/Bars), Effect, Motion (Gravity, Physics, Rigid Body, Soft Body, Rope, Explosion, Follow Path, Look At), Style, Glitch and Filters. Utils keeps compositions, Instance, Mouse Instance, Effector, Connector and Tracer.
- Long parameter labels wrap to a second line instead of being cut.
- The On checkbox is gone from effect and Effector panels: the stack's toggle and eye already do it.

### Fixed

- Light theme: accent text, icons and focus lines (props, ƒx, links, selected items) use a deeper teal with enough contrast; the bright turquoise stays for fills.
- The node-level `each` of 0.0.8 becomes an Each › Shape; the editor converts saved scenes when it opens them.

## 0.0.8

### Added

- **Each**: per-copy values for a shape's own parameters. When the first effect is a Clone, every copy is built with its Each values, numbers or formulas that read `element.index`, `count`, `row`, `column`, `u`, `v`, `distance` (0 at the centre, 1 for the furthest copy) and `random`. For example, a grid of donuts whose hole closes towards the edges: Inner = `19 * (1 - element.distance)`. Editor: an Each section in the shape's panel. Validation warns when Each cannot apply.

## 0.0.7

### Changed

- Donut: its panel section is titled Donut radius, and its parameters are labelled Outer and Inner.

## 0.0.6

### Added

- **Compress** deformer (`compress`, Deform menu): crowds the drawing towards a center line along one axis, or spreads it away with a negative Strength, while both ends of the box stay put and the order of points is kept. The center moves from Start at one edge to End at the other, so one Clone grid can carry a dense band that sweeps diagonally row by row. With Rigid Pieces first, marks keep their shape and pile into a solid bar. 87 modifiers in total.
- Compress icon, reference page and catalog entry.
- `pnpm run deploy`: publishes the hosted editor from a clean, pushed `main` after the tests, then checks the live version.
- Compress handles on the canvas: the center line from Start to End, the guides the marks follow, and handles to slide Start and End along their edges and to set Strength beside the center line.

### Changed

- The editor is no longer published to GitHub Pages; GitHub Actions only run the tests.
- Compress parameters are labelled Start and End.

### Fixed

- Saving the scene in the editor URL no longer raises an unhandled error when compression fails or is cut short; the URL is left as it was.
- Deformers after a Clone (Compress, Gather, Spherize and the rest) subdivided every copy at the scale of the original shape, not of the whole grid: a grid of small marks was cut into hundreds of points each. A 44 × 34 grid with Compress goes from about 200 ms to about 8 ms per frame, and its SVG from 6.5 MB to under 0.4 MB.

## 0.0.5

- Non-destructive SVG editing with 86 modifiers, parametric expressions, and animation timelines.
- Editable paths with cubic Bézier handles and canvas text editing.
- Light and dark workspaces with resizable Code, Notes, Debug, and Timeline panels.
- Commit Mono throughout the interface and bundled demo text.
- Twelve scenes available from the demo menu, with standalone playback and editable shared links.
- Updated pawn tool icon and favicon.
- Export SVG, PNG, MP4, project JSON, or runtime code.
