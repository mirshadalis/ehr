import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const directory = new URL('.vercel-api/', root);
await mkdir(directory, { recursive: true });
const manifest = JSON.parse(await readFile(new URL('api/package.json', root), 'utf8'));
const write = (name, value) => writeFile(new URL(name, directory), JSON.stringify(value, null, 2) + '\n');
await write('package.json', {
  name: 'ehr-api-staging', private: true, type: 'module',
  engines: { node: '24.x' }, dependencies: manifest.dependencies,
});
await cp(new URL('api/dist/', root), new URL('app/api/dist/', directory), { recursive: true });
await cp(new URL('contracts/abi/', root), new URL('app/contracts/abi/', directory), { recursive: true });
await write('vercel.json', {
  builds: [{ src: 'index.mjs', use: '@vercel/node', config: { includeFiles: 'app/contracts/abi/**' } }],
  routes: [{ src: '/(.*)', dest: '/index.mjs' }],
});
await writeFile(new URL('index.mjs', directory), `import { createApp } from './app/api/dist/app.js';

const ready = createApp().then(async (app) => {
  await app.init();
  return app.getHttpAdapter().getInstance();
});

export default async function handle(req, res) {
  return (await ready)(req, res);
}
`);
