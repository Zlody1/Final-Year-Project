const http = require('http');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const port = process.env.PORT || 3000;
const rootDir = __dirname;
const database = new Database(path.join(rootDir, 'taskflow.db'));

database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    boards_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    const userId = url.searchParams.get('userId');
    const user = userId && database.prepare('SELECT id, name, email, boards_json FROM users WHERE id = ?').get(userId);
    if (!user) {
      sendJson(res, 200, { user: null, boards: null });
      return true;
    }
    sendJson(res, 200, { user: { id: user.id, name: user.name, email: user.email }, boards: JSON.parse(user.boards_json) });
    return true;
  }

  if (req.method === 'PUT' && url.pathname === '/api/user') {
    const body = await readJson(req);
    if (!body.id || !body.name || !body.email) {
      sendJson(res, 400, { error: 'User id, name, and email are required.' });
      return true;
    }
    database.prepare(`
      INSERT INTO users (id, name, email, boards_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email, updated_at = CURRENT_TIMESTAMP
    `).run(body.id, body.name, body.email, JSON.stringify(Array.isArray(body.boards) ? body.boards : []));
    sendJson(res, 200, { user: { id: body.id, name: body.name, email: body.email } });
    return true;
  }

  if (req.method === 'PUT' && url.pathname === '/api/state') {
    const body = await readJson(req);
    if (!body.userId || !Array.isArray(body.boards)) {
      sendJson(res, 400, { error: 'A user id and boards array are required.' });
      return true;
    }
    const result = database.prepare('UPDATE users SET boards_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(body.boards), body.userId);
    if (!result.changes) {
      database.prepare('INSERT INTO users (id, name, email, boards_json) VALUES (?, ?, ?, ?)').run(body.userId, 'Local user', `${body.userId}@local.taskflow`, JSON.stringify(body.boards));
    }
    sendJson(res, 200, { saved: true });
    return true;
  }

  return false;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(() => sendJson(res, 400, { error: 'Invalid request.' }));
    return;
  }

  let requestedPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const safePath = path.normalize(requestedPath).replace(/^\/+/, '');
  const filePath = path.join(rootDir, safePath);

  if (!filePath.startsWith(rootDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('File not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  });
});

server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
