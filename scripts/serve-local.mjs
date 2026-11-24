import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import estimationData from '../netlify/functions/estimation-data.mjs';

const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/(.:)/, '$1'));
const port = Number(process.argv[2] || process.env.PORT || 3000);
const types = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if(pathname==='/api/estimation-data'){
      const result=await estimationData(new Request(`http://127.0.0.1:${port}${request.url}`,{method:request.method}));
      const body=Buffer.from(await result.arrayBuffer());
      response.writeHead(result.status,{...Object.fromEntries(result.headers),'Content-Length':body.length});
      response.end(body);
      return;
    }
    // wie Netlify (netlify.toml): /impressum → imprint.html, /datenschutz → datenschutz.html
    const alias = pathname === '/impressum' || pathname === '/impressum/' ? '/imprint.html' : pathname;
    const safePath = normalize(alias).replace(/^([/\\])+/, '');
    let file = resolve(join(root, safePath));
    if (!file.startsWith(root)) throw new Error('invalid path');
    let info = await stat(file).catch(() => null);
    if (!info && !extname(file)) { file += '.html'; info = await stat(file); }
    if (!info) throw new Error('not found');
    if (info.isDirectory()) { file = join(file, 'index.html'); info = await stat(file); }
    response.writeHead(200, {
      'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(response);
  } catch (_) {
    // wie Netlify: eigene 404-Seite mit echtem Status 404 (kein Fallback auf die Startseite)
    try {
      const page = join(root, '404.html');
      const info = await stat(page);
      response.writeHead(404, { 'Content-Type': types['.html'], 'Content-Length': info.size, 'Cache-Control': 'no-store' });
      createReadStream(page).pipe(response);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
    }
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Spioniro laeuft auf http://127.0.0.1:${port}`);
});
