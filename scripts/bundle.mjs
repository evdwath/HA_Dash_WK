import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const archiver = require('archiver');

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');

const UPLOAD_FIRST_README = `========================================================================
WATER PLANT MONITOR — CPANEL LINUX WEBSERVER DEPLOYMENT CHECKLIST
========================================================================

1. PREPARE MARIADB DATABASE IN CPANEL
   - Open cPanel -> Manage My Databases (MySQL Databases).
   - Create a database (e.g. cpaneluser_waterplant) and a user with ALL PRIVILEGES.
   - Open cPanel -> phpMyAdmin, select your new database, click Import, and upload:
       mariadb-schema-phpmyadmin.sql

2. UPLOAD & EXTRACT APPLICATION FILES
   - Upload cpanel-webserver-upload.zip into your app directory
     (e.g. /home/cpaneluser/waterplant-app) via cPanel File Manager and Extract it.
   - Note: This zip already includes the pre-built .next/ production bundle so
     shared hosting does not need to run "next build".

3. CREATE .env FILE
   - Copy .env.example to .env in /home/cpaneluser/waterplant-app/.env
   - Set DB_DRIVER=mariadb and enter your DB_HOST, DB_NAME, DB_USER, DB_PASSWORD.
   - Set APP_URL=https://monitor.yourdomain.com
   - Set strong random values for SESSION_SECRET and CRON_SECRET.
   - Generate Web Push VAPID keys locally once with:
       npx web-push generate-vapid-keys --json
     and paste VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY into .env.

4. CONFIGURE CPANEL NODE.JS APP
   - Open cPanel -> Setup Node.js App -> Create Application:
       * Node.js version : 20.x or 22.x
       * Application mode: Production
       * Application root: waterplant-app
       * Application URL : monitor.yourdomain.com (enable AutoSSL / HTTPS)
       * Startup file    : server.js
   - Click "Run NPM Install" (installs production dependencies).
   - Run "npm run db:seed" once via cPanel Terminal / SSH to create the
     initial Admin account (admin@waterplant.local / Admin123!).
     Change this password immediately after first login!
   - Click "Restart" on the Node.js App.

5. ADD 1-MINUTE WATCHDOG CRON JOB
   - Open cPanel -> Cron Jobs -> Once Per Minute (* * * * *):
     curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://monitor.yourdomain.com/api/cron/tick > /dev/null

Full instructions are in docs/CPANEL_DEPLOYMENT.md
`;

const INSTALL_ON_HA_GREEN = `========================================================================
WATER PLANT TELEMETRY FORWARDER — HOME ASSISTANT GREEN INSTALL GUIDE
========================================================================

1. COPY ADD-ON FOLDER TO HOME ASSISTANT GREEN
   - Extract this zip file on your computer.
   - Copy the "water_plant_telemetry" folder to /addons/ on your HA Green:
       * Via Windows Samba share: \\\\homeassistant\\addons\\water_plant_telemetry
       * Via SSH / SFTP: /addons/water_plant_telemetry
     (Confirm config.yaml sits directly inside /addons/water_plant_telemetry/config.yaml)

2. INSTALL THE LOCAL ADD-ON
   - In Home Assistant UI, go to: Settings -> Add-ons -> Add-on Store.
   - Click the three dots (top right) -> Check for updates (or Reload).
   - Under "Local add-ons", select "Water Plant Telemetry Forwarder".
   - Click Install (first build takes ~1-2 minutes).

3. CONFIGURE & START
   - In your Web Dashboard, open Admin Console -> Sites & Sensors.
   - Click "HA Green Add-on YAML" on your site to copy your server_url and site_api_key.
   - Paste into the Add-on Configuration tab, map your HA entity IDs
     (2x ultrasonic sensors, VSD pump switch/power/energy/voltage/current,
      inlet/outlet solenoids, flood sensor, siren, and optional water/pressure meters).
   - Click Save, enable "Start on boot" and "Watchdog", then click Start.

4. PROTECT HA GREEN eMMC FLASH (RECOMMENDED)
   - In HA /config/configuration.yaml, limit local recorder retention since
     your webserver stores long-term history:
       recorder:
         purge_keep_days: 10
         commit_interval: 30
   - Also install the official Tailscale add-on for private remote maintenance.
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
      archive.file(fullPath, { name: relZipPath });
    }
  }
}

function appendLfFile(archive, srcPath, zipName, mode) {
  const raw = fs.readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');
  archive.append(Buffer.from(raw, 'utf8'), { name: zipName, ...(mode ? { mode } : {}) });
}

async function main() {
  const nextBuildId = path.join(ROOT, '.next', 'BUILD_ID');
  if (!fs.existsSync(nextBuildId)) {
    throw new Error('Missing .next/BUILD_ID. Run "npm.cmd run build" before bundling.');
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });

  const sqlSrc = path.join(ROOT, 'db', 'migrations', 'mariadb', '001_initial.sql');
  const sqlDist = path.join(DIST_DIR, 'mariadb-schema-phpmyadmin.sql');
  fs.copyFileSync(sqlSrc, sqlDist);

  // 1. Webserver upload ZIP
  const webZipPath = path.join(DIST_DIR, 'cpanel-webserver-upload.zip');
  const webBytes = await createZip(webZipPath, (archive) => {
    const rootFiles = [
      'server.js',
      'package.json',
      'package-lock.json',
      'next.config.mjs',
      'tsconfig.json',
      'tailwind.config.ts',
      'postcss.config.mjs',
      '.env.example',
    ];
    for (const file of rootFiles) {
      const fp = path.join(ROOT, file);
      if (fs.existsSync(fp)) {
        archive.file(fp, { name: file });
      }
    }

    // Pre-built .next (excluding cache & trace)
    addDirectoryFiltered(archive, path.join(ROOT, '.next'), '.next', (zipPath) => {
      return zipPath.startsWith('.next/cache') || zipPath === '.next/trace';
    });

    // Source, public assets, DB migrations, docs
    addDirectoryFiltered(archive, path.join(ROOT, 'src'), 'src', () => false);
    addDirectoryFiltered(archive, path.join(ROOT, 'public'), 'public', () => false);
    addDirectoryFiltered(archive, path.join(ROOT, 'db'), 'db', () => false);
    addDirectoryFiltered(archive, path.join(ROOT, 'docs'), 'docs', () => false);
    addDirectoryFiltered(archive, path.join(ROOT, 'scripts'), 'scripts', (zipPath) => {
      return zipPath === 'scripts/verify-e2e.mjs' || zipPath === 'scripts/bundle.mjs';
    });

    // Convenience files at root
    archive.file(sqlSrc, { name: 'mariadb-schema-phpmyadmin.sql' });
    archive.append(Buffer.from(UPLOAD_FIRST_README.replace(/\r\n/g, '\n'), 'utf8'), {
      name: 'UPLOAD_FIRST_README.txt',
    });
  });

  // 2. HA Green Add-on ZIP
  const haZipPath = path.join(DIST_DIR, 'ha-green-addon.zip');
  const haBase = ROOT;
  const haBytes = await createZip(haZipPath, (archive) => {
    appendLfFile(archive, path.join(haBase, 'repository.yaml'), 'repository.yaml');
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'config.yaml'), 'water_plant_telemetry/config.yaml');
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'build.yaml'), 'water_plant_telemetry/build.yaml');
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'Dockerfile'), 'water_plant_telemetry/Dockerfile');
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'run.sh'), 'water_plant_telemetry/run.sh', 0o755);
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'app', 'main.py'), 'water_plant_telemetry/app/main.py');
    appendLfFile(archive, path.join(haBase, 'water_plant_telemetry', 'README.md'), 'water_plant_telemetry/README.md');
    archive.append(Buffer.from(INSTALL_ON_HA_GREEN.replace(/\r\n/g, '\n'), 'utf8'), {
      name: 'INSTALL_ON_HA_GREEN.txt',
    });
  });

  const sqlBytes = fs.statSync(sqlDist).size;
  console.log('\nBundles created successfully:');
  console.log(` - ${webZipPath} (${(webBytes / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(` - ${haZipPath} (${(haBytes / 1024).toFixed(1)} KB)`);
  console.log(` - ${sqlDist} (${(sqlBytes / 1024).toFixed(1)} KB)\n`);
}

main().catch((err) => {
  console.error('[bundle] Failed:', err);
  process.exit(1);
});
