/**
 * Zero-dependency static web server + local /api/live & /api/mtf mirror
 * Mirrors the Cloudflare Worker endpoints so localhost preview works identically.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import workerHandler from '../worker/src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..', 'site');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  try {
    const rawUrl = req.url || '/';
    if (rawUrl.startsWith('/api/')) {
      const fullUrl = `http://127.0.0.1:${PORT}${rawUrl}`;
      const webReq = new Request(fullUrl, { method: req.method });
      const webRes = await workerHandler.fetch(webReq);
      const body = await webRes.text();
      const headers = {};
      webRes.headers.forEach((v, k) => {
        headers[k] = v;
      });
      res.writeHead(webRes.status, headers);
      res.end(body);
      return;
    }

    const urlPath = rawUrl.split('?')[0];
    const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const safePath = path.normalize(path.join(SITE_DIR, relPath));

    if (!safePath.startsWith(SITE_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const data = await fs.readFile(safePath);
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`US Pre-Market Radar dashboard + live API serving at http://localhost:${PORT}`);
});
