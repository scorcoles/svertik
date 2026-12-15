/** The Brush tool, switched off for now: no button, no B, no Use as brush. Its code stays; true brings it all back. */
export const BRUSH_TOOL: boolean = false;

/**
 * Letters that arm the drawing tools (as in Figma and Illustrator): T text, P path, B brush (while it is on), R rectangle, O ellipse, L line.
 * R arms the rectangle only with nothing selected: with a selection it randomizes, as before. V and Esc (select)
 * and N (point editing) live with the canvas.
 */
export const TOOL_KEYS: Readonly<Record<string, string>> = { text: 'T', pen: 'P', ...(BRUSH_TOOL ? { brush: 'B' } : {}), rectangle: 'R', ellipse: 'O', line: 'L' };

/** The tool a key arms, or null. */
export function toolForKey(key: string): string | null {
  const letter = key.toUpperCase();
  return Object.keys(TOOL_KEYS).find((tool) => TOOL_KEYS[tool] === letter) ?? null;
}
