import asyncio
import gzip
import json
import logging
import os
import sqlite3
import statistics
import time
from collections import deque
from typing import Any, Dict, List, Optional, Union

import aiohttp
import websockets

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("water_plant_telemetry")

OPTIONS_PATH = "/data/options.json"
BUFFER_DB_PATH = "/data/buffer.db"
SUPERVISOR_WS_URL = os.environ.get("HA_WS_URL", "ws://supervisor/core/websocket")


def get_supervisor_token() -> str:
    token = (os.environ.get("SUPERVISOR_TOKEN") or os.environ.get("HASSIO_TOKEN") or "").strip()
    if token:
        return token
    s6_token_file = "/run/s6/container_environment/SUPERVISOR_TOKEN"
    if os.path.isfile(s6_token_file):
        with open(s6_token_file, "r", encoding="utf-8") as f:
            token = f.read().strip()
    return token


def load_options() -> Dict[str, Any]:
    with open(OPTIONS_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


class LocalBuffer:
    """SQLite FIFO buffer so 4G dropouts never lose water plant readings."""

    def __init__(self, path: str):
        self.conn = sqlite3.connect(path)
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sensor_key TEXT NOT NULL,
                value_json TEXT NOT NULL,
                recorded_at INTEGER NOT NULL
            )
            """
        )
        self.conn.commit()

    def enqueue(self, sensor_key: str, value: Union[float, bool], recorded_at: int) -> None:
        self.conn.execute(
            "INSERT INTO queue (sensor_key, value_json, recorded_at) VALUES (?, ?, ?)",
            (sensor_key, json.dumps(value), recorded_at),
        )
        self.conn.commit()

    def peek_batch(self, limit: int = 250) -> List[Dict[str, Any]]:
        cur = self.conn.execute(
            "SELECT id, sensor_key, value_json, recorded_at FROM queue ORDER BY id ASC LIMIT ?",
            (limit,),
        )
        rows = cur.fetchall()
        return [
            {
                "id": row[0],
                "sensor_key": row[1],
                "value": json.loads(row[2]),
                "recorded_at": row[3],
            }
            for row in rows
        ]

    def delete_up_to(self, max_id: int) -> None:
        self.conn.execute("DELETE FROM queue WHERE id <= ?", (max_id,))
        self.conn.commit()


def parse_ha_state(raw_state: Optional[str]) -> Optional[Union[float, bool]]:
    if raw_state is None:
        return None
    low = str(raw_state).strip().lower()
    if low in ("unknown", "unavailable", "none", ""):
        return None
    if low in ("on", "true", "open", "detected", "active"):
        return True
    if low in ("off", "false", "closed", "clear", "idle"):
        return False
    try:
        return float(raw_state)
    except ValueError:
        return None


class TelemetryForwarder:
    def __init__(self, opts: Dict[str, Any]):
        self.server_url = str(opts["server_url"]).rstrip("/")
        self.api_key = str(opts["site_api_key"]).strip()
        self.heartbeat_sec = int(opts.get("heartbeat_seconds", 60))
        self.min_change_pct = float(opts.get("min_change_pct", 0.5))
        self.spike_filter = bool(opts.get("spike_filter", True))

        raw_map = opts.get("entity_map", {}) or {}
        # Reverse map: ha_entity_id -> sensor_key
        self.entity_to_key: Dict[str, str] = {
            str(entity_id).strip(): sensor_key
            for sensor_key, entity_id in raw_map.items()
            if entity_id and str(entity_id).strip()
        }
        self.last_sent: Dict[str, Union[float, bool]] = {}
        self.recent_numeric: Dict[str, deque] = {}
        self.last_raw: Dict[str, float] = {}
        self.buffer = LocalBuffer(BUFFER_DB_PATH)

    def should_enqueue(self, sensor_key: str, val: Union[float, bool]) -> bool:
        prev = self.last_sent.get(sensor_key)
        if prev is None:
            return True
        if isinstance(val, bool) or isinstance(prev, bool):
            return val != prev
        if prev == 0:
            return abs(val) > 0.01
        pct_diff = abs((val - prev) / prev) * 100.0
        return pct_diff >= self.min_change_pct

    def apply_spike_filter(self, sensor_key: str, val: Union[float, bool]) -> Union[float, bool]:
        if not self.spike_filter or isinstance(val, bool):
            return val
        if "tank_" not in sensor_key:
            return val
        hist = self.recent_numeric.setdefault(sensor_key, deque(maxlen=5))
        prev_raw = self.last_raw.get(sensor_key)
        filtered = val
        if len(hist) >= 3:
            med = statistics.median(hist)
            is_single_spike = prev_raw is None or abs(val - prev_raw) > 10.0
            if abs(val - med) > 25.0 and is_single_spike:
                log.warning("Filtered ultrasonic spike on %s: raw=%s median=%s", sensor_key, val, med)
                filtered = round(med, 2)
        self.last_raw[sensor_key] = val
        hist.append(filtered)
        return filtered

    def normalize_units(
        self, sensor_key: str, val: Union[float, bool], attributes: Optional[Dict[str, Any]]
    ) -> Union[float, bool]:
        if isinstance(val, bool) or not attributes:
            return val
        unit = str(attributes.get("unit_of_measurement") or "").strip().lower()
        if sensor_key == "pump_current_a" and unit == "ma":
            return round(val / 1000.0, 2)
        if sensor_key == "pump_power_w" and unit == "kw":
            return round(val * 1000.0, 1)
        if sensor_key == "pump_energy_kwh" and unit == "wh":
            return round(val / 1000.0, 3)
        return val

    def handle_state(
        self,
        entity_id: str,
        raw_state: Optional[str],
        attributes: Optional[Dict[str, Any]] = None,
        force: bool = False,
    ) -> bool:
        sensor_key = self.entity_to_key.get(entity_id)
        if not sensor_key:
            return False
        parsed = parse_ha_state(raw_state)
        if parsed is None:
            return False
        normalized = self.normalize_units(sensor_key, parsed, attributes)
        cleaned = self.apply_spike_filter(sensor_key, normalized)
        if force or self.should_enqueue(sensor_key, cleaned):
            now_ms = int(time.time() * 1000)
            self.buffer.enqueue(sensor_key, cleaned, now_ms)
            self.last_sent[sensor_key] = cleaned
        return True

    async def flush_loop(self) -> None:
        backoff = 2
        endpoint = f"{self.server_url}/api/v1/ingest"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "Content-Encoding": "gzip",
        }
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as session:
            while True:
                batch = self.buffer.peek_batch(250)
                if not batch:
                    await asyncio.sleep(2)
                    continue

                payload = {
                    "sent_at": int(time.time() * 1000),
                    "readings": [
                        {
                            "sensor_key": item["sensor_key"],
                            "value": item["value"],
                            "recorded_at": item["recorded_at"],
                        }
                        for item in batch
                    ],
                }
                compressed = gzip.compress(json.dumps(payload).encode("utf-8"))
                try:
                    async with session.post(endpoint, data=compressed, headers=headers) as resp:
                        if 200 <= resp.status < 300:
                            self.buffer.delete_up_to(batch[-1]["id"])
                            backoff = 2
                            log.info("Flushed %d readings to dashboard.", len(batch))
                        else:
                            text = await resp.text()
                            log.error("Server rejected batch (%s): %s", resp.status, text[:200])
                            await asyncio.sleep(backoff)
                            backoff = min(backoff * 2, 120)
                except Exception as exc:
                    log.warning("Upload failed (4G offline? buffered locally): %s", exc)
                    await asyncio.sleep(backoff)
                    backoff = min(backoff * 2, 120)

    async def heartbeat_loop(self) -> None:
        while True:
            await asyncio.sleep(self.heartbeat_sec)
            now_ms = int(time.time() * 1000)
            for sensor_key, val in list(self.last_sent.items()):
                self.buffer.enqueue(sensor_key, val, now_ms)

    async def ha_websocket_loop(self) -> None:
        while True:
            try:
                token = get_supervisor_token()
                if not token:
                    log.error("SUPERVISOR_TOKEN is missing from environment and s6 container_environment.")
                    await asyncio.sleep(10)
                    continue
                async with websockets.connect(SUPERVISOR_WS_URL, max_size=4 * 1024 * 1024) as ws:
                    auth_req = json.loads(await ws.recv())
                    if auth_req.get("type") == "auth_required":
                        await ws.send(json.dumps({"type": "auth", "access_token": token}))
                        auth_res = json.loads(await ws.recv())
                        if auth_res.get("type") != "auth_ok":
                            raise RuntimeError(f"HA auth failed: {auth_res}")

                    # Fetch initial states
                    await ws.send(json.dumps({"id": 1, "type": "get_states"}))
                    states_res = json.loads(await ws.recv())
                    matched_entities = set()
                    for st in states_res.get("result", []):
                        eid = st.get("entity_id", "")
                        if self.handle_state(eid, st.get("state"), st.get("attributes"), force=True):
                            matched_entities.add(eid)

                    missing = [
                        f"{k}={eid}"
                        for eid, k in self.entity_to_key.items()
                        if eid not in matched_entities
                    ]
                    if missing:
                        log.warning("Mapped entities not ready or not found in HA: %s", ", ".join(missing))

                    # Subscribe to live state changes
                    await ws.send(json.dumps({"id": 2, "type": "subscribe_events", "event_type": "state_changed"}))
                    log.info(
                        "Subscribed to Home Assistant state_changed events (%d/%d entities matched).",
                        len(matched_entities),
                        len(self.entity_to_key),
                    )

                    async for raw_msg in ws:
                        msg = json.loads(raw_msg)
                        if msg.get("type") == "event":
                            data = msg.get("event", {}).get("data", {})
                            entity_id = data.get("entity_id", "")
                            new_state_obj = data.get("new_state") or {}
                            self.handle_state(
                                entity_id,
                                new_state_obj.get("state"),
                                new_state_obj.get("attributes"),
                                force=False,
                            )
            except Exception as exc:
                log.warning("HA WebSocket disconnected (%s); retrying in 5s...", exc)
                await asyncio.sleep(5)

    async def run(self) -> None:
        if not self.api_key:
            log.error("site_api_key is empty! Configure it in the Add-on settings.")
            while True:
                await asyncio.sleep(30)
        await asyncio.gather(
            self.ha_websocket_loop(),
            self.flush_loop(),
            self.heartbeat_loop(),
        )


if __name__ == "__main__":
    options = load_options()
    forwarder = TelemetryForwarder(options)
    asyncio.run(forwarder.run())
