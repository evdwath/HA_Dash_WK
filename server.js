const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const next = require('next');

// Load .env.local or .env from __dirname (or cwd fallback) for cPanel Phusion Passenger & local runs
const searchRoots = Array.from(new Set([__dirname, process.cwd()]));
for (const rootDir of searchRoots) {
  for (const envFile of ['.env.local', '.env']) {
    const fullPath = path.join(rootDir, envFile);
    if (!fs.existsSync(fullPath)) continue;
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

const dev = process.env.NODE_ENV === 'development';
const hostname = process.env.HOST || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);
const isPassenger = typeof PhusionPassenger !== 'undefined';

if (isPassenger) {
  PhusionPassenger.configure({ autoInstall: false });
}

const app = next({ dev, dir: __dirname });
const handle = app.getRequestHandler();
const preparePromise = app.prepare().catch((err) => {
  console.error('[server.js] Failed to prepare Next.js app:', err);
  throw err;
});

const server = http.createServer(async (req, res) => {
  try {
    await preparePromise;
    await handle(req, res);
  } catch (err) {
    console.error('[server.js] Error occurred handling', req.url, err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal server error');
    }
  }
});

if (isPassenger) {
  server.listen('passenger', () => {
    console.log('> Water Plant Monitor ready on Phusion Passenger (production=' + !dev + ')');
  });
} else {
  server.listen(port, hostname, () => {
    console.log(`> Water Plant Monitor ready on http://${hostname}:${port} (dev=${dev})`);
  });
}
