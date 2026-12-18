// Testserver: liefert die App aus und spielt Supabase nach (POST /rest/v1/rpc/<funktion>),
// gegen ein lokales Postgres. js/config.js wird dabei auf diesen Server umgebogen.
//   PGHOST=localhost PGUSER=postgres node tests/support/server.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { rpcAsAnon } = require('./db');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };

function start(port = 0, { backend = true } = {}) {
  const pool = backend ? new Pool() : null;
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'apikey, content-type, authorization');
    if (req.method === 'OPTIONS') return res.end();
    const m = /^\/rest\/v1\/rpc\/(moerder_[a-z_]+)$/.exec(req.url);
    if (m && req.method === 'POST' && pool) {
      let body = '';
      for await (const c of req) body += c;
      res.setHeader('Content-Type', 'application/json');
      try {
        const out = await rpcAsAnon(pool, m[1], body ? JSON.parse(body) : {});
        res.end(JSON.stringify(out === undefined ? null : out));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ message: e.message }));
      }
      return;
    }
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.statusCode = 404; return res.end('404'); }
      if (p === '/js/config.js') {
        const url = backend ? `http://localhost:${server.address().port}` : '';
        data = data.toString('utf8')
          .replace(/supabaseUrl: '[^']*'/, `supabaseUrl: '${url}'`)
          .replace(/supabaseKey: '[^']*'/, `supabaseKey: '${backend ? 'sb_publishable_test' : ''}'`);
      }
      res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(port, () => resolve({
    url: `http://localhost:${server.address().port}/`,
    close: async () => {
      if (server.closeAllConnections) server.closeAllConnections();
      await new Promise(r => server.close(r));
      if (pool) await pool.end();
    },
  })));
}

if (require.main === module) {
  start(+process.argv[2] || 8000).then(s => console.log('Mörderspiel-Testserver läuft auf ' + s.url));
}
module.exports = { start };
