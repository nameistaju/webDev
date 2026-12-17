import { mkdir, rm, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(compRoot, '..');
const distDir = path.join(compRoot, 'dist');

const sharedAlias = {
  '@wis/shared-types': path.join(repoRoot, 'packages/shared-types/src/index.ts'),
  '@wis/shared-utils': path.join(repoRoot, 'packages/shared-utils/src/index.ts'),
};

const externals = [
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
  'playwright',
  'fflate',
];

async function runBuild() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });

  await build({
    configFile: false,
    root: compRoot,
    publicDir: false,
    resolve: { alias: sharedAlias },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: false,
      target: 'node20',
      lib: {
        entry: {
          index: path.join(compRoot, 'src/index.ts'),
          cli: path.join(compRoot, 'src/cli.ts'),
          'mcp-server': path.join(compRoot, 'src/mcp-server.ts'),
        },
        formats: ['es'],
      },
      rollupOptions: {
        external: externals,
        output: {
          entryFileNames: '[name].js',
        },
      },
    },
  });

  await writeFile(
    path.join(distDir, 'README.txt'),
    'Web Inspector Studio Local Companion build output. Run `node dist/cli.js` to start on 127.0.0.1:47832.\n',
  );
}

runBuild().catch((error) => {
  console.error(error);
  process.exit(1);
});
