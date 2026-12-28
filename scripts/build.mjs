import { verifyBuiltPages } from './verify-built-pages.mjs';
import { portalFonts } from './portal-fonts.mjs';
import { hostedMovieDocument } from './movie-document.mjs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAppPaused, resolveApp } from '../assets/site-app-catalog.js';
import { buildACE } from '../ace/scripts/build.mjs';
import { syncSiteNavigation } from './sync-site-navigation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'public');
const excluded = new Set([
  '.git', '.github', '.agents', '.codex', '.firebase', 'api', '.gitignore', 'node_modules',
  'public', 'scripts', 'chordly', 'package.json', 'package-lock.json', 'server.js',
  'vercel.json', 'README.md', 'docs', 'ace', 'firebase-blueprint.json', 'firebase.json', 'firestore.indexes.json', 'firebase-debug.log',
  '.firebaserc', 'firestore.rules', 'storage.rules', 'ticket-analyzer.js', 'supabase', 'server-lib', 'proxy.js', 'cloudflare-worker', 'rust-app', '.vercel', '.wrangler'
]);

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)));
  });
}

await syncSiteNavigation({ root });

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

const entries = await readdir(root, { withFileTypes: true });
for (const entry of entries) {
  if (isAppPaused(resolveApp('/' + entry.name)?.id) || excluded.has(entry.name) || entry.name.startsWith('.env') || entry.name.endsWith('.log')) continue;
  await cp(path.join(root, entry.name), path.join(output, entry.name), {
    recursive: true,
    filter: source => !isAppPaused(resolveApp('/' + path.relative(root, source).split(path.sep).join('/'))?.id)
  });
}

await cp(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), path.join(output, 'assets/supabase-sdk.js'));
await writeFile(path.join(output, 'release-info.js'), `window.TAITHAI_RELEASE = ${JSON.stringify({ updatedAt: new Date().toISOString(), revision: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '').match(/^[a-f0-9]{40}$/i)?.[0].slice(0,12) || '' })};\n`);

for (const [url, source] of portalFonts) {
  await cp(path.join(root, source), path.join(output, url));
}

const pdfSource = path.join(root, 'node_modules/pdfjs-dist');
const pdfOutput = path.join(output, 'assets/pdfjs');
await mkdir(pdfOutput, { recursive: true });
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  await cp(path.join(pdfSource, 'legacy/build', file), path.join(pdfOutput, file));
}
for (const item of ['cmaps', 'standard_fonts', 'wasm', 'LICENSE']) {
  await cp(path.join(pdfSource, item), path.join(pdfOutput, item), { recursive: true });
}

const movieMemorySource = path.join(root, 'Movie Memory');
const movieMemoryAssets = path.join(output, 'movie-memory-assets');
await mkdir(movieMemoryAssets, { recursive: true });
for (const asset of ['styles.css', 'app.js', 'ticket-movie-resolver.js', 'account.js', 'account-loader.js', 'auth-feedback.js', 'game.css', 'game.js', 'feature-pages.css', 'dashboard.js', 'recommendations.css', 'recommendations.js', 'preferences.css', 'preferences.js', 'settings.css', 'settings.js']) {
  await cp(path.join(movieMemorySource, asset), path.join(movieMemoryAssets, asset));
}
for (const folder of ['feature-icons', 'app-icons']) {
  await cp(path.join(movieMemorySource, 'assets', folder), path.join(movieMemoryAssets, folder), { recursive: true });
}
await cp(path.join(movieMemorySource, 'manifest.webmanifest'), path.join(movieMemoryAssets, 'manifest.webmanifest'));

const movieMemoryRoutes = path.join(output, 'Movie-Memory');
await mkdir(movieMemoryRoutes, { recursive: true });
async function writeMoviePage(source, directory) {
  const html = await readFile(path.join(movieMemorySource, source), 'utf8');
  await writeFile(path.join(directory, 'index.html'), hostedMovieDocument(html));
}
await writeMoviePage('index.html', movieMemoryRoutes);
for (const route of ['add', 'movie', 'account', 'posters', 'rewatch', 'review']) {
  const routeDirectory = path.join(movieMemoryRoutes, route);
  await mkdir(routeDirectory, { recursive: true });
  await writeMoviePage('index.html', routeDirectory);
}
for (const [route, source] of [['game', 'game.html'], ['dashboard', 'dashboard.html'], ['recommendations', 'recommendations.html'], ['install', 'install.html'], ['tutorial', 'tutorial.html'], ['settings', 'settings.html'], ['profile', 'profile.html']]) {
  const routeDirectory = path.join(movieMemoryRoutes, route);
  await mkdir(routeDirectory, { recursive: true });
  await writeMoviePage(source, routeDirectory);
}

const inbox = path.join(output, 'support', 'inbox');
await mkdir(inbox, { recursive: true });
await cp(path.join(root, 'admin', 'index.html'), path.join(inbox, 'index.html'));

if (!isAppPaused('ace')) await buildACE({ output: path.join(output, 'ACE'), basePath: '/ACE', siteUrl: 'https://taithai.app/ACE' });

await run(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build', 'chordly', ...(process.env.TAITHAI_BUILD_BUNDLER === 'webpack' ? ['--webpack'] : [])]);
await cp(path.join(root, 'chordly', 'out'), path.join(output, 'Chordly'), { recursive: true });

await verifyBuiltPages(output);
console.log('Static site and enabled applications prepared in public/');
