# cPanel Linux + Home Assistant Green Deployment Guide

This guide walks through deploying the **Water Plant Monitor** web application on standard **cPanel Linux hosting with MariaDB and Node.js**, and connecting your **Home Assistant Green** sites.

---

## 1. Create the MariaDB Database in cPanel
1. Log into **cPanel → Manage My Databases** (or *MySQL Databases*).
2. Create a new database, e.g., `cpaneluser_waterplant`.
3. Create a database user with a strong password, e.g., `cpaneluser_wpuser`.
4. Add the user to the database with **ALL PRIVILEGES**.
5. Import the schema:
   - Open **cPanel → phpMyAdmin**, select your new database, click **Import**, and upload [`db/migrations/mariadb/001_initial.sql`](../db/migrations/mariadb/001_initial.sql).
   - *(Alternatively, if you have SSH access, run `npm run db:migrate` after configuring `.env`.)*

---

## 2. Upload & Configure the Node.js App in cPanel
1. Upload the project files (excluding `node_modules`, `.next`, `data/`, `.env.local`) into a folder such as `/home/cpaneluser/waterplant-app`.
2. Generate Web Push VAPID keys (run locally once with `npx web-push generate-vapid-keys --json`).
3. Create `/home/cpaneluser/waterplant-app/.env` using `.env.example` as a template:
   ```ini
   DB_DRIVER=mariadb
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_NAME=cpaneluser_waterplant
   DB_USER=cpaneluser_wpuser
   DB_PASSWORD=your_strong_db_password

   APP_URL=https://monitor.yourdomain.com
   SESSION_SECRET=64_char_random_hex_string
   CRON_SECRET=32_char_random_secret_token

   VAPID_SUBJECT=mailto:alerts@yourdomain.com
   VAPID_PUBLIC_KEY=your_vapid_public_key
   VAPID_PRIVATE_KEY=your_vapid_private_key
   ```
4. In **cPanel → Setup Node.js App**:
   - **Node.js version:** `20.x` or `22.x`
   - **Application mode:** `Production`
   - **Application root:** `waterplant-app`
   - **Application URL:** your subdomain, e.g., `monitor.yourdomain.com` (make sure AutoSSL / HTTPS is enabled!)
   - **Application startup file:** `server.js`
5. Click **Run NPM Install** (or via SSH run `npm install --omit=dev && npm run build`).
6. If starting fresh without seeded data, run `npm run db:seed` once via SSH (or cPanel Terminal) to create the initial Admin login (`admin@waterplant.local` / `Admin123!`) — **immediately change the Admin password after logging in!**
7. Restart the Node.js App in cPanel.

---

## 3. Configure the 1-Minute Watchdog Cron Job
cPanel Shared Hosting does not run background daemons, so a 1-minute Cron Job triggers site offline detection and session cleanup:
1. Open **cPanel → Cron Jobs**.
2. Choose **Common Settings → Once Per Minute (`* * * * *`)**.
3. Set Command:
   ```bash
   curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://monitor.yourdomain.com/api/cron/tick > /dev/null
   ```
4. Save. You can verify it anytime from **Admin Console → System & cPanel Cron → Run Watchdog Tick Now**.

---

## 4. Home Assistant Green Best Practices (Site #1 to #6+)
1. **Protect the HA Green 32 GB eMMC Flash:**
   In each HA Green's `/config/configuration.yaml`, limit local `recorder` retention to 7–14 days since your central server keeps long-term history:
   ```yaml
   recorder:
     purge_keep_days: 10
     commit_interval: 30
   ```
2. **Install Tailscale Add-on:** Install the official **Tailscale** add-on on each HA Green for secure private remote maintenance access without opening router ports.
3. **Install Water Plant Telemetry Forwarder:** In Home Assistant **Settings → Add-ons → Add-on Store → ⋮ → Repositories**, add `https://github.com/evdwath/HA_Dash_WK` (or see [`water_plant_telemetry/README.md`](../water_plant_telemetry/README.md)).
4. **Mini-UPS:** Power the HA Green and 4G LTE router from a small 12V DC mini-UPS so offline/power-cut events are reported accurately.
