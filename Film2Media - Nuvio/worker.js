import { handleAddonRequest } from './addon/handler.js';
import { renderDashboardHtml } from './addon/dashboard.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return new Response(renderDashboardHtml(url.origin), {
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'text/html; charset=utf-8',
        },
      });
    }

    const res = await handleAddonRequest(request, {
      f2mBase: env?.F2M_BASE,
      tmdbKey: env?.TMDB_KEY,
    });
    if (res) return res;

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
  },
};
