/** Effects that put the drawing in space, and those that leave it there for the one after them. */
const MAKES = new Set(['extrude', 'revolve', 'inflate', 'polyhedron', 'mesh', 'clone3d']);
const KEEPS = new Set(['clone3d', 'rotate3d', 'ends', 'randomseed']);

/**
 * Effects that bend a solid: they move every point of its surface in space, and it stays one solid, lit as it is
 * after. Each only says where a point goes (see bentSolid in solidmesh.ts).
 */
export const SOLID_BENDERS: ReadonlySet<string> = new Set(['noise', 'chisel', 'twist', 'bend', 'taper', 'spherize', 'wave', 'ripple']);

/**
 * What an effect at `index` of a stack gets in space: `solid` (faces of a 3D shape, Extrude, Revolve, Inflate or Polyhedron),
 * `cards` (the flat copies of a Clone 3D) or null, a flat drawing. `solidShape`: the stack is a 3D shape's.
 * `passive`: effects that don't touch the drawing (filters, masks).
 */
export function spaceBefore(stack: readonly { type: string; enabled?: boolean }[], index: number, solidShape: boolean, passive: (type: string) => boolean = () => false): 'solid' | 'cards' | null {
  let now: 'solid' | 'cards' | null = solidShape ? 'solid' : null;
  for (const { type, enabled } of stack.slice(0, index)) {
    if (enabled === false || passive(type)) continue;
    if (MAKES.has(type)) now = type === 'clone3d' && now !== 'solid' ? 'cards' : 'solid';
    else if (!KEEPS.has(type) && !((type === 'bevel' || type === 'marble' || type === 'texture' || type === 'relief' || type === 'imagefill' || type === 'material' || type === 'opacity' || type === 'color' || type === 'crack' || SOLID_BENDERS.has(type)) && now === 'solid') && !((type === 'color' || type === 'opacity') && now === 'cards')) now = null;
  }
  return now;
}

/**
 * Effects with nothing to do on a solid, whose drawing is its faces: those that rework each face's outline (gaps open
 * between them), that melt them into one flat shape, that need open lines, that make a solid of a flat drawing or
 * light one, and Sort, which undoes their depth.
 */
const NOT_ON_SOLIDS = new Set([
  'simplify', 'roundcorners', 'blob', 'roughen', 'trim', 'inline', 'expand', 'separate', 'intersection', 'stringart', 'spiderweb', 'radialcut',
  'boolean', 'metaball', 'layers', 'ribs', 'sand', 'objectfill', 'morph', 'weave', 'spirograph', 'castshadow',
  'rope', 'ends', 'widthprofile', 'softbody', 'pathwrap', 'shapevalues',
  'extrude', 'revolve', 'inflate', 'polyhedron', 'mesh', 'lift', 'sort',
]);
/** …and on the flat copies of a Clone 3D, each still a drawing of its own. */
const NOT_ON_CARDS = new Set(['extrude', 'revolve', 'inflate', 'polyhedron', 'mesh', 'lift', 'layers', 'ribs', 'shapevalues', 'sort']);

/**
 * Whether an effect placed at `index` of a stack would work on a 3D drawing it has nothing to do with: `solid`, `cards`
 * (the copies of a Clone 3D), or null when it may go there. What was a solid stays its faces, whatever bends it after.
 */
export function unfitIn3d(type: string, stack: readonly { type: string; enabled?: boolean }[], index: number, solidShape: boolean): 'solid' | 'cards' | null {
  const before = stack.slice(0, index).filter((m) => m.enabled !== false && MAKES.has(m.type));
  const solid = solidShape || before.some((m) => m.type !== 'clone3d');
  if (solid) return NOT_ON_SOLIDS.has(type) ? 'solid' : null;
  return before.length && NOT_ON_CARDS.has(type) ? 'cards' : null;
}
