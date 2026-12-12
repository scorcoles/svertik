import { describe, expect, it, vi } from 'vitest';
import { crc32, zip } from './zip';
import { pageAddress, playFiles, webZip, withPreviewTags } from './web-export';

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

  it('reads the page address as a folder, adding https:// when missing', () => {
    expect(pageAddress('')).toBeNull();
    expect(pageAddress('www.vertik.net/demos/burst')?.href).toBe('https://www.vertik.net/demos/burst/');
    expect(pageAddress('https://a.com/x/index.html?y=1#z')?.href).toBe('https://a.com/x/index.html');
    expect(pageAddress('ftp://a.com/')).toBeNull();
  });

  it('adds the preview tags with the image\'s full address, and the scene\'s name as title', () => {
    const html = '<html><head><title>svertik · play</title></head><body></body></html>';
    const out = withPreviewTags(html, { name: 'Burst & "co"', address: pageAddress('www.vertik.net/demos/burst'), image: true });
    expect(out).toContain('<title>Burst &amp; &quot;co&quot;</title>');
    expect(out).toContain('<meta property="og:image" content="https://www.vertik.net/demos/burst/preview.jpg" />');
    expect(out).toContain('<meta property="og:url" content="https://www.vertik.net/demos/burst/" />');
    expect(out).toContain('summary_large_image');
    // Without an address: a relative image and no og:url.
    const bare = withPreviewTags(html, { name: 'x', address: null, image: true });
    expect(bare).toContain('content="preview.jpg"');
    expect(bare).not.toContain('og:url');
  });

  it('packs the licence and notices of the Play page with it', async () => {
    const served: Record<string, string> = {
      'play-manifest.json': JSON.stringify({ 'play.html': { file: 'assets/play-1.js' } }),
      'play.html': '<html><head><title>Play</title></head><body></body></html>',
      'assets/play-1.js': '/*! svertik Play */',
      LICENSE: 'GNU GENERAL PUBLIC LICENSE',
      NOTICE: 'svertik notice',
      'play-SOURCE.txt': 'Built from commit 123',
      'play-THIRD-PARTY-NOTICES.txt': 'three (MIT)',
    };
    const base = new URL('https://editor.example/');
    vi.stubGlobal('fetch', async (url: URL) => {
      const body = served[url.pathname.slice(1)];
      return body === undefined ? new Response('', { status: 404 }) : new Response(body);
    });
    try {
      const text = new TextDecoder().decode(await (await webZip({ name: 'Scene' } as never, {}, base)).arrayBuffer());
      for (const name of ['LICENSE', 'NOTICE', 'SOURCE.txt', 'THIRD-PARTY-NOTICES.txt']) expect(text).toContain(name);
      expect(text).toContain('Built from commit 123');
      expect(text).toContain('three (MIT)');
      expect(text).not.toContain('play-SOURCE.txt');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
