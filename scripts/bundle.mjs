import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const archiver = require('archiver');

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const WEB_DIST_DIR = path.join(ROOT, 'web-dist');
const PHP_APP_DIR = path.join(ROOT, 'php-app');

const UPLOAD_FIRST_README = `========================================================================
WATER PLANT MONITOR — CPANEL PHP + MARIADB DEPLOYMENT CHECKLIST
========================================================================
(Zero Node.js, zero SSH, and zero Composer required!)

1. PREPARE MARIADB DATABASE IN CPANEL
   - Open cPanel -> Manage My Databases (MySQL Databases).
   - Create a database (e.g. cpaneluser_waterplant) and a user with ALL PRIVILEGES.
   - Open cPanel -> phpMyAdmin, select your new database, click Import, and upload:
       mariadb-schema-phpmyadmin.sql

2. UPLOAD & EXTRACT INTO YOUR WEBSITE FOLDER
   - In cPanel -> File Manager, open your domain's document root
     (e.g. /home/cpaneluser/waterkloof.xsight.co.za/).
   - Delete any leftover Node.js files (server.js, .next/, next.config.*, etc.)
     but KEEP your .env file if you already filled it in!
   - Upload cpanel-webserver-upload.zip and click Extract.
   - Confirm .htaccess, api.php, index.html, assets/, and backend/ sit directly
     inside your domain's document root.

3. VERIFY YOUR .env FILE
   - Enable "Show Hidden Files (dotfiles)" in File Manager Settings.
   - Ensure .env exists in your domain's document root (copy .env.example if needed)
     with your MariaDB credentials (DB_HOST=127.0.0.1, DB_PORT=3306, DB_NAME,
     DB_USER, DB_PASSWORD), APP_URL, SESSION_SECRET, CRON_SECRET, and VAPID keys.
   - Direct browser requests to .env, backend/, and *.sql are blocked by .htaccess.

4. TEST HEALTH & COMPLETE FIRST-TIME BROWSER SETUP
   - Visit https://YOUR_DOMAIN/api/health
     You should see: {"ok":true,"driver":"php-mariadb",...}
   - Visit https://YOUR_DOMAIN/
     You will automatically see the First-Time System Setup screen where you
     create your Admin login, company name, and Site #1 (and get your HA API Key).

5. ADD 1-MINUTE WATCHDOG CRON JOB
   - Open cPanel -> Cron Jobs -> Once Per Minute (* * * * *):
     curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://YOUR_DOMAIN/api/cron/tick > /dev/null

Full instructions are in docs/CPANEL_DEPLOYMENT.md
`;

const INSTALL_ON_HA_GREEN = `========================================================================
WATER PLANT TELEMETRY FORWARDER — HOME ASSISTANT GREEN INSTALL GUIDE
========================================================================

OPTION A: GITHUB ADD-ON REPOSITORY (EASIEST IN HA GUI)
   - In Home Assistant: Settings -> Apps -> App Store -> 3 dots -> Repositories
   - Paste: https://github.com/evdwath/HA_Dash_WK
   - Refresh and install "Water Plant Telemetry Forwarder".

OPTION B: LOCAL ADD-ON FOLDER (SAMBA / STUDIO CODE SERVER)
   - Extract this zip file on your computer.
   - Copy the "water_plant_telemetry" folder to /addons/ on your HA Green:
       * Via Windows Samba share: \\\\homeassistant\\addons\\water_plant_telemetry
       * Via Studio Code Server / SSH: /addons/water_plant_telemetry
     (Confirm config.yaml sits directly inside /addons/water_plant_telemetry/config.yaml)
   - In Home Assistant UI: Settings -> Apps -> App Store -> 3 dots -> Check for updates.
   - Install "Water Plant Telemetry Forwarder" under Local add-ons.

CONFIGURE & START:
   - In your Web Dashboard, open Admin Console -> Sites & Sensors.
   - Click "HA Green Add-on YAML" on your site to copy your server_url and site_api_key.
   - Paste into the App's Configuration tab, map your HA entity IDs, click Save,
     enable "Start on boot" and "Watchdog", then click Start.
`;

function createZip(outPath, buildFn) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => resolve(archive.pointer()));
    archive.on('warning', (err) => {
      if (err.code === 'ENOENT') console.warn('[bundle] warning:', err.message);
      else reject(err);
    });
    archive.on('error', reject);

    archive.pipe(output);
    Promise.resolve(buildFn(archive))
      .then(() => archive.finalize())
      .catch(reject);
  });
}

function addDirectoryFiltered(archive, srcDir, destPrefix, shouldExclude) {
  if (!fs.existsSync(srcDir)) return;
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(srcDir, entry.name);
    const relZipPath = destPrefix ? `${destPrefix}/${entry.name}` : entry.name;
    if (shouldExclude(relZipPath, entry)) continue;
    if (entry.isDirectory()) {
      addDirectoryFiltered(archive, fullPath, relZipPath, shouldExclude);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.php') || entry.name === '.htaccess') {
        const lf = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
        archive.append(Buffer.from(lf, 'utf8'), { name: relZipPath });
      } else {
        archive.file(fullPath, { name: relZipPath });
      }
    }
  }
}

function appendLfFile(archive, srcPath, zipName, mode) {
  const raw = fs.readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');
  archive.append(Buffer.from(raw, 'utf8'), { name: zipName, ...(mode ? { mode } : {}) });
}

async function main() {
  const builtIndex = path.join(WEB_DIST_DIR, 'index.html');
  if (!fs.existsSync(builtIndex)) {
    throw new Error('Missing web-dist/index.html. Run "npm.cmd run build" before bundling.');
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });

  const sqlSrc = path.join(ROOT, 'db', 'migrations', 'mariadb', '001_initial.sql');
  const sqlDist = path.join(DIST_DIR, 'mariadb-schema-phpmyadmin.sql');
  fs.copyFileSync(sqlSrc, sqlDist);

  // 1. Pure PHP + Static SPA cPanel Upload ZIP
  const webZipPath = path.join(DIST_DIR, 'cpanel-webserver-upload.zip');
  const webBytes = await createZip(webZipPath, (archive) => {
    // Built React SPA (index.html, assets/*, icon.svg, manifest.json, sw.js)
    addDirectoryFiltered(archive, WEB_DIST_DIR, '', () => false);

    // PHP Backend + Apache .htaccess + api.php
    addDirectoryFiltered(archive, PHP_APP_DIR, '', () => false);

    // Example env + docs + schema
    archive.file(path.join(ROOT, '.env.example'), { name: '.env.example' });
    archive.file(sqlSrc, { name: 'mariadb-schema-phpmyadmin.sql' });
    addDirectoryFiltered(archive, path.join(ROOT, 'docs'), 'docs', () => false);
    archive.append(Buffer.from(UPLOAD_FIRST_README.replace(/\r\n/g, '\n'), 'utf8'), {
      name: 'UPLOAD_FIRST_README.txt',
    });
  });

  // 2. HA Green Add-on ZIP
  const haZipPath = path.join(DIST_DIR, 'ha-green-addon.zip');
  const haBytes = await createZip(haZipPath, (archive) => {
    appendLfFile(archive, path.join(ROOT, 'repository.yaml'), 'repository.yaml');
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'config.yaml'), 'water_plant_telemetry/config.yaml');
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'build.yaml'), 'water_plant_telemetry/build.yaml');
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'Dockerfile'), 'water_plant_telemetry/Dockerfile');
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'run.sh'), 'water_plant_telemetry/run.sh', 0o755);
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'app', 'main.py'), 'water_plant_telemetry/app/main.py');
    appendLfFile(archive, path.join(ROOT, 'water_plant_telemetry', 'README.md'), 'water_plant_telemetry/README.md');
    archive.append(Buffer.from(INSTALL_ON_HA_GREEN.replace(/\r\n/g, '\n'), 'utf8'), {
      name: 'INSTALL_ON_HA_GREEN.txt',
    });
  });

  const sqlBytes = fs.statSync(sqlDist).size;
  console.log('\nBundles created successfully:');
  console.log(` - ${webZipPath} (${(webBytes / 1024).toFixed(1)} KB)`);
  console.log(` - ${haZipPath} (${(haBytes / 1024).toFixed(1)} KB)`);
  console.log(` - ${sqlDist} (${(sqlBytes / 1024).toFixed(1)} KB)\n`);
}

main().catch((err) => {
  console.error('[bundle] Failed:', err);
  process.exit(1);
});
