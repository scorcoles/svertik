import { describe, expect, it } from 'vitest';
import { crc32, zip } from './zip';
import { playFiles } from './web-export';

describe('web export', () => {
  it('lists the Play page with everything it may import, once', () => {
    const files = playFiles({
      'play.html': { file: 'assets/play-1.js', imports: ['_shared'], dynamicImports: ['noise.ts'], css: ['assets/play.css'] },
      _shared: { file: 'assets/shared-2.js', assets: ['assets/font.woff2'] },
      'noise.ts': { file: 'assets/noise-3.js', imports: ['_shared'] },
      'index.html': { file: 'assets/editor-4.js' },
    });
    expect(files).toEqual(['assets/font.woff2', 'assets/noise-3.js', 'assets/play-1.js', 'assets/play.css', 'assets/shared-2.js']);
  });

  it('writes a stored zip with UTF-8 names and the right checksums', async () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
    const bytes = new Uint8Array(await zip([{ name: 'a.txt', data: 'hello' }, { name: 'ñ/b.json', data: '{}' }]).arrayBuffer());
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(14, true)).toBe(0x3610a686);
    // End of central directory: two entries.
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(bytes.length - 22 + 10, true)).toBe(2);
  });
});
