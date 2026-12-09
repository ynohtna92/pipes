import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import path from 'node:path';

const project = fileURLToPath(new URL('.', import.meta.url));

const output = path.join(project, 'build');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, project, ['HTTP_PORT', 'PUBLIC_ORIGIN', 'VITE_DEV_TOOLS']);

  const devTools = env.VITE_DEV_TOOLS === 'true';

  const publicUrl = new URL(env.PUBLIC_ORIGIN || 'http://localhost:3000');
  if (!['http:', 'https:'].includes(publicUrl.protocol))
    throw Error('PUBLIC_ORIGIN must be an HTTP or HTTPS origin');
  const publicOrigin = publicUrl.origin;

  let buildOutput = output;

  const target = process.env.PIPES_API_URL || `http://127.0.0.1:${env.HTTP_PORT || 3000}`;

  return {
    root: path.join(project, 'src/client'),
    cacheDir: path.join(project, '.cache/vite'),
    define: { __DEV_TOOLS__: JSON.stringify(devTools) },
    css: {
      postcss: {
        plugins: devTools
          ? []
          : [
              {
                postcssPlugin: 'exclude-developer-styles',
                Rule(rule: { selector: string; remove(): void }) {
                  if (/[.#](?:developer|dev-[\w-]+|palette[\w-]*)\b/.test(rule.selector))
                    rule.remove();
                },
              },
            ],
      },
    },
    build: { outDir: output, emptyOutDir: true, sourcemap: false },
    server: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', (request) => {
              request.setHeader('Origin', new URL(env.PUBLIC_ORIGIN || target).origin);
            });
          },
        },
      },
    },
    plugins: [
      {
        name: 'developer-controls',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            html = html.replaceAll('__PIPES_PUBLIC_ORIGIN__', publicOrigin);
            return devTools
              ? html.replace(/<!-- dev-tools:(?:start|end) -->/g, '')
              : html.replace(/<!-- dev-tools:start -->[\s\S]*?<!-- dev-tools:end -->/g, '');
          },
        },
      },
      {
        name: 'precompress',
        apply: 'build',
        configResolved(config) {
          buildOutput = config.build.outDir;
        },
        async closeBundle() {
          for (const name of await readdir(buildOutput, { recursive: true })) {
            if (!/\.(html|js|css|json|svg)$/.test(name)) continue;
            const file = path.join(buildOutput, name);

            const bytes = await readFile(file);
            await writeFile(file + '.gz', gzipSync(bytes, { level: 9 }));
            await writeFile(
              file + '.br',
              brotliCompressSync(bytes, {
                params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
              }),
            );
          }
        },
      },
    ],
  };
});
