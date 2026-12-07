#!/usr/bin/with-contenv sh
set -eu

echo "[water-plant-telemetry] Starting Home Assistant Green Telemetry Forwarder..."
exec python3 -u /app/main.py
