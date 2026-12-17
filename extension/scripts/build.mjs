import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/postcss';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(extRoot, '..');
const distDir = path.join(extRoot, 'dist');

const isTest = process.argv.includes('--test');
const isWatch = process.argv.includes('--watch');

const shadowDomPostcssPlugin = () => ({
  postcssPlugin: 'wis-shadow-dom-transform',
  Once(root) {
    // 1. Rewrite bare :root selectors to :root, :host so CSS variables resolve inside Shadow DOM.
    root.walkRules((rule) => {
      if (rule.selector && rule.selector.includes(':root') && !rule.selector.includes(':host')) {
        rule.selector = rule.selector.replace(/:root\b/g, ':root, :host');
      }
      // 2. Convert rem units to fixed px (1rem = 16px) so host page html { font-size } never scales toolbar UI.
      rule.walkDecls((decl) => {
        if (decl.value.includes('rem')) {
          decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, num) => {
            const px = Number.parseFloat(num) * 16;
            return `${Number.isInteger(px) ? px : Number(px.toFixed(3))}px`;
          });
        }
      });
    });
  },
});
shadowDomPostcssPlugin.postcss = true;

const sharedAlias = {
  '@wis/shared-types': path.join(repoRoot, 'packages/shared-types/src/index.ts'),
  '@wis/shared-utils': path.join(repoRoot, 'packages/shared-utils/src/index.ts'),
};

async function prepareStaticAssets() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await cp(path.join(extRoot, 'public'), distDir, { recursive: true });

  const pkg = JSON.parse(await readFile(path.join(extRoot, 'package.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(path.join(extRoot, 'public/manifest.json'), 'utf8'));
  manifest.version = pkg.version;

  if (isTest) {
    // Test builds allow Playwright to automate scripting + captureVisibleTab on local fixture servers; production builds stay activeTab-only.
    manifest.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*', '<all_urls>'];
  }

  await writeFile(path.join(distDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function runBuild() {
  await prepareStaticAssets();

  // Pass 1: Background service worker (ESM)
  await build({
    configFile: false,
    root: extRoot,
    publicDir: false,
    resolve: { alias: sharedAlias },
    define: {
      __TEST__: JSON.stringify(isTest),
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: isTest ? 'inline' : false,
      minify: !isTest,
      lib: {
        entry: path.join(extRoot, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    logLevel: 'info',
  });

  // Pass 2: Content script (self-contained IIFE with Shadow DOM Tailwind CSS inlined)
  await build({
    configFile: false,
    root: extRoot,
    publicDir: false,
    plugins: [react()],
    resolve: { alias: sharedAlias },
    css: {
      postcss: {
        plugins: [tailwindcss(), shadowDomPostcssPlugin()],
      },
    },
    define: {
      __TEST__: JSON.stringify(isTest),
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: isTest ? 'inline' : false,
      minify: !isTest,
      watch: isWatch ? {} : null,
      lib: {
        entry: path.join(extRoot, 'src/content/index.tsx'),
        name: 'WebInspectorStudioContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    logLevel: 'info',
  });

  // Pass 3: Lazy-injected Accessibility engine runner (ISOLATED world only via chrome.scripting.executeScript)
  await build({
    configFile: false,
    root: extRoot,
    publicDir: false,
    resolve: { alias: sharedAlias },
    define: {
      __TEST__: JSON.stringify(isTest),
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: isTest ? 'inline' : false,
      minify: !isTest,
      lib: {
        entry: path.join(extRoot, 'src/a11y/a11y-runner.ts'),
        name: 'WebInspectorStudioA11yRunner',
        formats: ['iife'],
        fileName: () => 'a11y-runner.js',
      },
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    logLevel: 'info',
  });

  // Pass 4: Standalone Responsive Studio Tab (immune to host-page CSP)
  await build({
    configFile: false,
    root: extRoot,
    publicDir: false,
    resolve: { alias: sharedAlias },
    define: {
      __TEST__: JSON.stringify(isTest),
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: isTest ? 'inline' : false,
      minify: !isTest,
      lib: {
        entry: path.join(extRoot, 'src/responsive-tab/index.ts'),
        name: 'WebInspectorStudioResponsiveTab',
        formats: ['iife'],
        fileName: () => 'responsive-tab.js',
      },
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    logLevel: 'info',
  });
}

await runBuild();
