import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The corner shows v.ab12. Slice the full hash: --short=4 grows when four characters are ambiguous.
function commitPrefix() {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 4);
  } catch {
    return 'dev';
  }
}
const VERSION = commitPrefix();
process.env.VITE_APP_VERSION = VERSION;

export const SINGLE_NAME = 'living-room-poker.html';

// Into the markup rather than set from JavaScript, so the version paints on the first frame with the loading screen
const versionTag = () => ({
  name: 'version-tag',
  transformIndexHtml: (html) => html.replaceAll('%APP_VERSION%', VERSION)
});

// The single file is built into dist-single/ and copied next to the site as dist/living-room-poker.html
const placeSingle = () => ({
  name: 'place-single',
  apply: 'build',
  closeBundle() {
    mkdirSync('dist', { recursive: true });
    copyFileSync('dist-single/index.html', `dist/${SINGLE_NAME}`);
    rmSync('dist-single', { recursive: true, force: true });
  }
});

// What loads before play is one script. Lazy: the lessons, the room's furniture, the multiplayer code, and p3p2's own lazy parts.
const LAZY = /src\/(tutorial|net|room|figures)\/|p3p2(-(core|panel|qr|local|smooth|pack))?\.js/;

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __SINGLE__: JSON.stringify(single) },
    plugins: [versionTag(), ...(single ? [viteSingleFile({ removeViteModuleLoader: true }), placeSingle()] : [])],
    // p3p2's README: without this the dev server hands every visitor the whole library, where a build loads 2 KB
    optimizeDeps: { exclude: ['@p3p2/client'] },
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      outDir: single ? 'dist-single' : 'dist',
      emptyOutDir: true,
      assetsInlineLimit: single ? 100000000 : 4096,
      chunkSizeWarningLimit: 1200,
      modulePreload: { polyfill: false },
      rolldownOptions: single ? {} : {
        output: {
          codeSplitting: {
            groups: [{ name: (id) => (LAZY.test(id) ? null : 'index') }]
          }
        }
      }
    },
    server: { port: 5190, host: true }
  };
});
