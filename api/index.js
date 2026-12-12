import fs from 'node:fs';
import path from 'node:path';
import { handleAddonRequest } from '../addon/handler.js';
import { renderDashboardHtml } from '../addon/dashboard.js';

const rootDir = process.cwd();

function readPluginFile(relPath) {
  const fullPath = path.join(rootDir, 'plugin', relPath);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath, 'utf8');
}

export default async function handler(req, res) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const origin = `${proto}://${host}`;
  const fullUrl = new URL(req.url || '/', origin);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.end();
    return;
  }

  if (fullUrl.pathname === '/' || fullUrl.pathname === '/index.html') {
    res.statusCode = 200;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(renderDashboardHtml(origin));
    return;
  }

  if (fullUrl.pathname === '/plugin/manifest.json') {
    const raw = readPluginFile('manifest.json');
    if (!raw) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(raw);
    return;
  }

  if (fullUrl.pathname === '/plugin/providers/film2media.js') {
    const raw = readPluginFile(path.join('providers', 'film2media.js'));
    if (!raw) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.end(raw);
    return;
  }

  const webReq = new Request(fullUrl.toString(), { method: req.method });
  const webRes = await handleAddonRequest(webReq, {
    f2mBase: process.env.F2M_BASE,
    tmdbKey: process.env.TMDB_KEY,
  });

  if (webRes) {
    res.statusCode = webRes.status;
    webRes.headers.forEach((v, k) => res.setHeader(k, v));
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
    return;
  }

  res.statusCode = 404;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: 'Not found' }));
}
