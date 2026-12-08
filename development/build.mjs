import { execFile } from 'node:child_process';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const publicEntries = [
  'index.html', 'acompanhar.html', 'app.html', 'admin.html', 'gestao.html', 'equipe.html', 'privacidade.html',
  'analytics.js', 'atualizar.js', 'firebase-config.js', 'operacao.js', 'sw.js',
  'manifest.webmanifest', 'manifest-equipe.webmanifest', 'manifest-gestao.webmanifest', 'robots.txt', 'sitemap.xml'
];
const publicDirectories = {
  icons: /\.(png|svg)$/, img: /\.(jpg|png)$/, vendor: /\.(js|txt)$/,
  pages: /\.js$/, components: /\.js$/, services: /\.js$/, utils: /\.js$/, styles: /\.css$/
};

async function copyTree(source, target, allowed) {
  await mkdir(target);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || /\.(test|spec)\./.test(entry.name)) continue;
    if (entry.isDirectory()) await copyTree(join(source, entry.name), join(target, entry.name), allowed);
    else if (entry.isFile() && allowed.test(entry.name)) await cp(join(source, entry.name), join(target, entry.name));
  }
}

export async function build(output) {
  await mkdir(output);
  for (const name of publicEntries) await cp(join(root, name), join(output, name));
  for (const [name, allowed] of Object.entries(publicDirectories)) {
    await copyTree(join(root, name), join(output, name), allowed);
  }
  await run(process.execPath, [
    join(root, 'node_modules/tailwindcss/lib/cli.js'), '--input', join(root, 'development/tailwind.css'),
    '--config', join(root, 'development/tailwind.config.cjs'), '--output', join(output, 'styles/tailwind.css'), '--minify'
  ], { cwd: root });
  await writeFile(join(output, 'versao.json'), JSON.stringify({ v: process.env.COMMIT_REF || 'dev' }) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = fileURLToPath(new URL('../_site', import.meta.url));
  await rm(output, { recursive: true, force: true });
  await build(output);
  console.log('Artefato estático gerado em _site/.');
}
