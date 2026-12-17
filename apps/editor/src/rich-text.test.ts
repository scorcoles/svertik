import { builtins, effectDescriptions } from '@svertik/engine';
import { describe, expect, it } from 'vitest';
import { ES_EFFECTS } from './i18n/es-effects';
import { labelsOf, richText, type Block, brief } from './rich-text';

const lines = (blocks: Block[]) => blocks.flatMap((b) => (b.kind === 'list' ? b.items : [b.spans])).map((spans) => spans.map((s) => s.text).join(''));

describe('rich help text', () => {
  it('opens a paragraph per parameter and marks parameters and code', () => {
    const blocks = richText('Hangs paths (as ropes. Really). Slack adds length; see `rope`. Pinned › Start frees an end.', ['Slack', 'Pinned']);
    expect(lines(blocks)).toEqual(['Hangs paths (as ropes. Really).', 'Slack adds length; see rope.', 'Pinned › Start frees an end.']);
    expect(blocks[1]).toMatchObject({ spans: [{ text: 'Slack', kind: 'param' }, {}, { text: 'rope', kind: 'code' }, {}] });
    expect(blocks[2]).toMatchObject({ spans: [{ text: 'Pinned › Start', kind: 'param' }, {}] });
  });
  it('marks what formulas read', () => {
    expect(richText('Follows scene.time.')).toEqual([{ kind: 'text', spans: [{ text: 'Follows ' }, { text: 'scene.time', kind: 'code' }, { text: '.' }] }]);
    expect(labelsOf({ time: { label: 'Time (s)' }, growth: {} })).toEqual(['Time', 'Growth']);
  });
  it('makes a list of modes, and no parameter out of part of a word', () => {
    const blocks = richText('Colours: `a` one; `b` two; `c` three.', []);
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'list']);
    expect(richText('Sized Áre', ['Size', 're'])).toEqual([{ kind: 'text', spans: [{ text: 'Sized Áre' }] }]);
  });
  it('loses no word of any description, in either language', () => {
    const words = (s: string) => s.replace(/[`\s;.]/g, '');
    for (const m of builtins) {
      const en = effectDescriptions[m.type]!, labels = labelsOf(m.params ?? {});
      for (const text of [en, ES_EFFECTS[en]!]) expect(words(lines(richText(text, labels)).join('')), m.type).toBe(words(text));
    }
  });
});

describe('brief', () => {
  it('keeps the first sentence, without asides', () => {
    expect(brief('Folds the drawing (a fan (or two), a curtain) in pleats. Use it with care.')).toBe('Folds the drawing in pleats.');
    expect(brief('`solid` colours it, e.g. a logo')).toBe('solid colours it, e.g. a logo');
  });
});
