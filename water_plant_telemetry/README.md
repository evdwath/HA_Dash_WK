# Water Plant Telemetry Forwarder (Home Assistant Green Add-on)

Lightweight Home Assistant Add-on designed for **Home Assistant Green** (`aarch64`), built to survive unstable 4G/LTE cellular connections without losing telemetry.

## Features
- Connects directly to Home Assistant's local Supervisor WebSocket API (`SUPERVISOR_TOKEN` — no manual long-lived token required).
- **Change-based + Heartbeat sending:** Sends instant updates when a pump, solenoid, flood sensor, or siren changes state, plus periodic heartbeats every 60s.
- **4G Offline SQLite Buffer:** Queues unsent readings in `/data/buffer.db` if cellular internet drops, then flushes compressed gzipped JSON batches once connectivity returns.
- **Ultrasonic Spike Filter:** Rejects single-sample condensation/echo glitches on ultrasonic tank sensors.

## Installation on Home Assistant Green

### Option A: GitHub Add-on Repository (Recommended via HA GUI)
1. In Home Assistant: **Settings → Add-ons → Add-on Store → ⋮ (top right) → Repositories**.
2. Paste `https://github.com/evdwath/HA_Dash_WK` and click **Add**.
3. Refresh the Add-on Store, open **Water Plant Telemetry Forwarder**, and click **Install**.

### Option B: Local Add-on Folder (via Samba or Studio Code Server)
1. Extract `ha-green-addon.zip` on your computer.
2. Copy the `water_plant_telemetry` folder directly into `/addons/` on your Home Assistant Green:
   - **Windows Samba share:** `\\homeassistant\addons\water_plant_telemetry` (so `config.yaml` is at `\\homeassistant\addons\water_plant_telemetry\config.yaml`)
   - **SSH / Studio Code Server:** `/addons/water_plant_telemetry/config.yaml`
3. In Home Assistant, open **Settings → Add-ons → Add-on Store → ⋮ → Check for updates**.
4. Under **Local add-ons**, open **Water Plant Telemetry Forwarder**, and click **Install**.

## Configuration
1. In your central Web Dashboard (**Admin Console → Sites & Sensors**), click **HA Green Add-on YAML** for the site to copy your `server_url`, `site_api_key`, and entity template.
2. Paste into the Add-on **Configuration** tab, update the `entity_map` IDs to match your physical HA entities, click **Save**, and **Start** the add-on.
3. Check the **Log** tab to confirm `"Subscribed to Home Assistant state_changed events"` and `"Flushed ... readings to dashboard."`
