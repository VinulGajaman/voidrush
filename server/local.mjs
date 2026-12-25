// Tries the web game together with its server on this computer: npm run web && node server/local.mjs, then http://localhost:8790
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { database } from './local-db.mjs';
import { handle } from './worker.ts';

const ROOT = fileURLToPath(new URL('../web', import.meta.url)), PORT = Number(process.env.PORT ?? 8790), env = database(process.env.DB_FILE ?? ':memory:');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.json': 'application/json', '.ogg': 'audio/ogg', '.wasm': 'application/wasm' };
createServer(async (req, res) => {
  let url; try { url = new URL(req.url ?? '/', `http://localhost:${PORT}`); } catch { res.writeHead(400).end('Not understood'); return; }
  if (url.pathname.startsWith('/api/')) {
    const parts = []; for await (const p of req) parts.push(p);
    const r = await handle(new Request(url, { method: req.method, body: parts.length ? Buffer.concat(parts) : undefined, headers: { 'cf-connecting-ip': req.socket.remoteAddress ?? '', ...(req.headers.origin ? { origin: req.headers.origin } : {}) } }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text()); return;
  }
  let path; try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end('Not understood'); return; }
  const file = normalize(join(ROOT, path === '/' ? '/index.html' : path));
  if (!file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'cache-control': url.pathname.startsWith('/art/') ? 'max-age=600' : 'no-cache', 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
