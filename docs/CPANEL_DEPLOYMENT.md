# cPanel Linux (PHP 8 + MariaDB) + Home Assistant Green Deployment Guide

This guide deploys the **Water Plant Monitor** web application on **standard cPanel Linux hosting using PHP 8.x + Apache + MariaDB** — **no Node.js, no Composer, and no SSH/Terminal access required**.

---

## 1. Create the MariaDB Database in cPanel
1. Log into **cPanel → Manage My Databases** (or *MySQL Databases*).
2. Create a new database, e.g., `cpaneluser_waterplant`.
3. Create a database user with a strong password, e.g., `cpaneluser_wpuser`.
4. Add the user to the database with **ALL PRIVILEGES**.
5. Import the schema:
   - Open **cPanel → phpMyAdmin**, select your new database, click **Import**, and upload [`db/migrations/mariadb/001_initial.sql`](../db/migrations/mariadb/001_initial.sql) (or `dist/mariadb-schema-phpmyadmin.sql`).

---

## 2. Upload & Extract to Your Domain Folder
1. Open **cPanel → File Manager** and navigate to your domain's document root (e.g., `waterkloof.xsight.co.za` or `public_html`).
2. Click **Settings** (top right) and enable **Show Hidden Files (dotfiles)** so `.htaccess` and `.env` are visible.
3. Upload `dist/cpanel-webserver-upload.zip` and click **Extract**.
   - Ensure `.htaccess`, `api.php`, `index.html`, `assets/`, and `backend/` sit directly inside your domain's document root.
4. Make sure your `.env` file is in that same folder with your MariaDB credentials (`DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`), `APP_URL`, `SESSION_SECRET`, `CRON_SECRET`, and `VAPID_*` keys.
   - `.htaccess` blocks direct HTTP requests to `.env`, `backend/`, and `*.sql`.
5. Ensure **PHP 8.1, 8.2, or 8.3** is active for your domain under **cPanel → MultiPHP Manager**.

---

## 3. First-Time Browser Setup & Verification
1. Open `https://YOUR_DOMAIN/api/health` in your browser:
   - You should see `{"ok":true,"driver":"php-mariadb",...}`.
2. Open `https://YOUR_DOMAIN/` in your browser:
   - When the database has no users yet, the page automatically shows the **First-Time System Setup** screen.
   - Enter your company name, admin email/password, and Site #1 name/code — it creates your Admin account and reveals your Site #1 Home Assistant API key immediately.

---

## 4. Configure the 1-Minute Watchdog Cron Job
1. Open **cPanel → Cron Jobs**.
2. Choose **Common Settings → Once Per Minute (`* * * * *`)**.
3. Set Command (replacing `YOUR_CRON_SECRET` and `YOUR_DOMAIN`):
   ```bash
   curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://YOUR_DOMAIN/api/cron/tick > /dev/null
   ```
4. Save. You can test it anytime from **Admin Console → System & cPanel Cron → Run Watchdog Tick Now**.

---

## 5. Home Assistant Green Best Practices (Site #1 to #6+)
1. **Protect the HA Green 32 GB eMMC Flash:**
   In each HA Green's `/config/configuration.yaml`, limit local `recorder` retention since your central server keeps long-term history:
   ```yaml
   recorder:
     purge_keep_days: 10
     commit_interval: 30
   ```
2. **Install Tailscale App/Add-on:** Install the official **Tailscale** app on each HA Green for secure private remote maintenance access without opening router ports.
3. **Install Water Plant Telemetry Forwarder:** In Home Assistant **Settings → Apps → App Store → ⋮ → Repositories**, add `https://github.com/evdwath/HA_Dash_WK` (or see [`water_plant_telemetry/README.md`](../water_plant_telemetry/README.md)).
4. **Mini-UPS:** Power the HA Green and 4G LTE router from a small 12V DC mini-UPS so offline/power-cut events are reported accurately.
