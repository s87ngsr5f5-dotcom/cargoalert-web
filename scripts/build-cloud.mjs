import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const distDir = join(root, 'dist');
const apiSrc = readFileSync(join(root, 'backend', 'api.mjs'), 'utf8');

const assets = {};
for (const entry of readdirSync(distDir)) {
  const full = join(distDir, entry);
  if (entry === 'server' || statSync(full).isDirectory()) continue;
  assets['/' + entry] = entry.endsWith('.webp') ? readFileSync(full).toString('base64') : readFileSync(full, 'utf8');
}
for(const entry of ['assets/truck-top.png','assets/truck-perspective.webp','vendor/gsap.min.js']){
  assets['/'+entry]=readFileSync(join(distDir,entry),/\.(png|webp)$/.test(entry)?'base64':'utf8');
}
assets['/'] = assets['/index.html'];

const workerFooter = `
const ASSETS=${JSON.stringify(assets)};
export default {async fetch(request,env,ctx){const path=new URL(request.url).pathname;if(path.startsWith('/api/'))return api(request,env,ctx);const asset=ASSETS[path];if(asset===undefined)return new Response('Not found',{status:404});if(path.endsWith('.webp')||path.endsWith('.png'))return new Response(Uint8Array.from(atob(asset),c=>c.charCodeAt(0)),{headers:{'Content-Type':path.endsWith('.png')?'image/png':'image/webp','Cache-Control':'public,max-age=86400'}});const type=path.endsWith('.css')?'text/css':/\\.(mjs|js)$/.test(path)?'text/javascript':path.endsWith('.svg')?'image/svg+xml':'text/html';return new Response(asset,{headers:{'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'}});},async scheduled(event,env,ctx){ctx.waitUntil(dispatch(env));}};
`;

mkdirSync(join(distDir, 'server'), { recursive: true });
const outPath = join(distDir, 'server', 'index.js');
writeFileSync(outPath, apiSrc + '\n' + workerFooter, 'utf8');
console.log(`Built ${outPath} (${Object.keys(assets).length} assets)`);
