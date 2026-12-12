import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { handleAddonRequest } from './addon/handler.js';
import { renderDashboardHtml } from './addon/dashboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '7000', 10);
const HOST = process.env.HOST || '0.0.0.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
};

function getLanAddresses(port) {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addrs.push(`${net.address}:${port}`);
      }
    }
  }
  return addrs;
}

function readPluginFile(relPath) {
  const fullPath = path.join(__dirname, 'plugin', relPath);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath, 'utf8');
}

const server = http.createServer(async (req, res) => {
  try {
    const hostHeader = req.headers.host || `127.0.0.1:${PORT}`;
    const origin = `http://${hostHeader}`;
    const fullUrl = new URL(req.url || '/', origin);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      res.end();
      return;
    }

    if (fullUrl.pathname === '/' || fullUrl.pathname === '/index.html') {
      const html = renderDashboardHtml(origin, getLanAddresses(PORT));
      res.writeHead(200, { ...CORS, 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (fullUrl.pathname === '/plugin/manifest.json') {
      const raw = readPluginFile('manifest.json');
      if (!raw) {
        res.writeHead(404, CORS);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(raw);
      return;
    }

    if (fullUrl.pathname === '/plugin/providers/film2media.js') {
      const raw = readPluginFile(path.join('providers', 'film2media.js'));
      if (!raw) {
        res.writeHead(404, CORS);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(raw);
      return;
    }

    const webReq = new Request(fullUrl.toString(), {
      method: req.method,
      headers: req.headers,
    });
    const webRes = await handleAddonRequest(webReq, {
      f2mBase: process.env.F2M_BASE,
      tmdbKey: process.env.TMDB_KEY,
    });

    if (webRes) {
      const headers = {};
      webRes.headers.forEach((v, k) => {
        headers[k] = v;
      });
      res.writeHead(webRes.status, headers);
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
      return;
    }

    res.writeHead(404, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found' }));
  } catch (err) {
    res.writeHead(500, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err?.message || 'Internal error' }));
  }
});

server.listen(PORT, HOST, () => {
  const lans = getLanAddresses(PORT);
  console.log('');
  console.log('Film2Media Nuvio Add-on & Plugin Server is running!');
  console.log(`  Dashboard:       http://127.0.0.1:${PORT}/`);
  console.log(`  Nuvio Add-on:    http://127.0.0.1:${PORT}/manifest.json`);
  console.log(`  Nuvio Plugin:    http://127.0.0.1:${PORT}/plugin/manifest.json`);
  for (const lan of lans) {
    console.log(`  LAN Add-on URL:  http://${lan}/manifest.json`);
    console.log(`  LAN Plugin URL:  http://${lan}/plugin/manifest.json`);
  }
  console.log('');
});
