import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'vite';

await test('developer controls are compiled out unless explicitly enabled', async () => {
  const project = fileURLToPath(new URL('../../', import.meta.url));

  const original = process.env.VITE_DEV_TOOLS;

  const originalOrigin = process.env.PUBLIC_ORIGIN;
  try {
    for (const flag of ['', 'false', 'true']) {
      process.env.VITE_DEV_TOOLS = flag;
      process.env.PUBLIC_ORIGIN =
        flag === 'true'
          ? ''
          : flag === 'false'
            ? 'https://play.example.net/'
            : 'https://pipes.example.com';
      const origin = process.env.PUBLIC_ORIGIN
        ? new URL(process.env.PUBLIC_ORIGIN).origin
        : 'http://localhost:3000';

      const outDir = path.join(project, '.qa', 'build-' + (flag || 'default'));
      await build({
        configFile: path.join(project, 'vite.config.ts'),
        build: { outDir },
        logLevel: 'silent',
      });
      const files = await readdir(outDir, { recursive: true });

      assert(!files.some((name) => name.includes('puzzles.json')), 'Catalog stays server-side');
      const artifacts = await Promise.all(
        files
          .filter((name) => /\.(html|js|css)$/.test(name))
          .map((name) => readFile(path.join(outDir, name), 'utf8')),
      );

      const output = artifacts.join('\n');
      for (const marker of [
        'dev-load',
        'dev-solve',
        'dev-panel',
        'Developer controls',
        'palette-mode',
      ]) {
        assert.equal(
          output.includes(marker),
          flag === 'true',
          `Flag ${flag || '(unset)'}: ${marker}`,
        );
      }
      assert(!output.includes('__DEV_TOOLS__'));
      const html = await readFile(path.join(outDir, 'index.html'), 'utf8');
      assert.equal(html.includes('id="developer"'), flag === 'true');
      assert(html.includes('id="board"'));
      assert(html.includes('id="hint"'));
      assert(html.includes(`rel="canonical" href="${origin}/"`));
      assert(html.includes(`property="og:url" content="${origin}/"`));
      assert.equal(html.split(`${origin}/social-preview.png`).length - 1, 3);
      assert(!output.includes('__PIPES_PUBLIC_ORIGIN__'));
      assert(!output.includes('chatgpt.site'));
      const { gunzipSync, brotliDecompressSync } = await import('node:zlib');
      assert.equal(gunzipSync(await readFile(path.join(outDir, 'index.html.gz'))).toString(), html);
      assert.equal(
        brotliDecompressSync(await readFile(path.join(outDir, 'index.html.br'))).toString(),
        html,
      );
      assert(
        files.some((name) => name.endsWith('.js.br')),
        'Compressed bundles are still emitted',
      );
    }
  } finally {
    if (originalOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
    else process.env.PUBLIC_ORIGIN = originalOrigin;
    if (original === undefined) delete process.env.VITE_DEV_TOOLS;
    else process.env.VITE_DEV_TOOLS = original;
  }
});
