// Plain help text as something to read: short paragraphs, lists, and the effect's own parameters, `code` and what formulas read (scene.time) marked.
// The descriptions stay plain text (the reference docs and agents read them too); all this is worked out from them.

/** The names of an effect's parameters as its panel shows them, without their units. */
export const labelsOf = (params: Record<string, { label?: string }>): string[] =>
  Object.entries(params).map(([name, spec]) => (spec.label ?? name.charAt(0).toUpperCase() + name.slice(1)).replace(/ \(.*\)$/, ''));

export interface Span { text: string; kind?: 'param' | 'code' }
export type Block = { kind: 'text'; spans: Span[] } | { kind: 'list'; items: Span[][] };

/** A paragraph takes sentences up to about this many characters. */
const PARAGRAPH = 200;

/** Cuts `text` after each match of `mark` that is outside parentheses and `code`. */
function splitOutside(text: string, mark: RegExp): string[] {
  const out: string[] = [];
  let depth = 0, code = false, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '`') code = !code;
    else if (code) continue;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (!depth) {
      mark.lastIndex = i;
      const m = mark.exec(text);
      if (m) { out.push(text.slice(from, i + 1)); i += m[0].length - 1; from = i + 1; }
    }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}
const sentences = (text: string) => splitOutside(text, /[.!?]\s+(?=[\p{Lu}\d`(¿¡])/uy);

/** What an effect does in a few words, for its menu: the first sentence, without its asides in parentheses. */
export function brief(text: string): string {
  let first = sentences(text)[0] ?? '', before;
  do { before = first; first = first.replace(/\s*\([^()]*\)/g, ''); } while (first !== before);
  return first.replace(/`/g, '').trim();
}

function labelPattern(labels: readonly string[]): string {
  const names = [...new Set(labels)].filter((l) => l.length > 1).sort((a, b) => b.length - a.length).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // (With the option it names, if it does: Pinned › Start.)
  return names.length ? `(?<![\\p{L}\\d])(?:${names.join('|')})(?![\\p{L}\\d])(?: › \\p{Lu}[\\p{L}\\d]*)?` : '(?!)';
}

function spansOf(text: string, pattern: string): Span[] {
  const spans: Span[] = [];
  let from = 0;
  for (const m of text.matchAll(new RegExp(`\`([^\`]+)\`|(?<![\\p{L}\\d.])((?:scene|element|event|props|this)(?:\\.[a-z]\\w*)+)|${pattern}`, 'gu'))) {
    if (m.index > from) spans.push({ text: text.slice(from, m.index) });
    const code = m[1] ?? m[2];
    spans.push(code !== undefined ? { text: code, kind: 'code' } : { text: m[0], kind: 'param' });
    from = m.index + m[0].length;
  }
  if (from < text.length) spans.push({ text: text.slice(from) });
  return spans;
}

/** `labels`: the effect's parameters (labelsOf). */
export function richText(text: string, labels: readonly string[] = []): Block[] {
  const pattern = labelPattern(labels), starts = new RegExp(`^(?:\`|${pattern})`, 'u');
  const blocks: Block[] = [];
  let paragraph = '';
  const flush = () => { if (paragraph) blocks.push({ kind: 'text', spans: spansOf(paragraph, pattern) }); paragraph = ''; };
  sentences(text).forEach((sentence, i) => {
    // "…: `one` does this; `two` does that; `three`…": a list.
    const parts = splitOutside(sentence, /;\s+/y), colon = parts[0]!.search(/:\s/);
    const items = [parts[0]!.slice(colon + 1).trim(), ...parts.slice(1)];
    if (colon > 0 && items.length >= 3 && items.every((item) => starts.test(item))) {
      paragraph += (paragraph && ' ') + parts[0]!.slice(0, colon + 1);
      flush();
      blocks.push({ kind: 'list', items: items.map((item) => spansOf(item.replace(/[;.]$/, ''), pattern)) });
      return;
    }
    // What it is stands alone; then a parameter opens a paragraph, and so does a paragraph that is long enough.
    if (i === 1 || starts.test(sentence) || paragraph.length + sentence.length > PARAGRAPH) flush();
    paragraph += (paragraph && ' ') + sentence;
  });
  flush();
  return blocks;
}
