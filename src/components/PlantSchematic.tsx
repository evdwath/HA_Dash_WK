import type { SensorItem } from '@/types/dashboard';

interface PlantSchematicProps {
  sensors: SensorItem[];
  hiddenSensorKeys: Set<string>;
  embedded?: boolean;
}

export default function PlantSchematic({ sensors, hiddenSensorKeys, embedded = false }: PlantSchematicProps) {
  const byKey = new Map<string, SensorItem>();
  for (const s of sensors) {
    if (!hiddenSensorKeys.has(s.sensor_key)) {
      byKey.set(s.sensor_key, s);
    }
  }

  const tank1 = byKey.get('tank_1_level');
  const tank2 = byKey.get('tank_2_level');
  const inletValve = byKey.get('solenoid_inlet');
  const outletValve = byKey.get('solenoid_outlet');
  const pumpState = byKey.get('pump_state');
  const pumpPower = byKey.get('pump_power_w');
  const pumpVoltage = byKey.get('pump_voltage_v');
  const pumpCurrent = byKey.get('pump_current_a');
  const floodSensor = byKey.get('flood_sensor');
  const sirenState = byKey.get('siren_state');
  const waterFlow = byKey.get('water_flow_lpm');
  const waterTotal = byKey.get('water_total_m3');
  const pressure = byKey.get('pressure_bar');

  const pumpRunning = pumpState?.latest_bool === 1 || (pumpPower?.latest_num ?? 0) > 50;
  const inletOpen = inletValve?.latest_bool === 1;
  const outletOpen = outletValve?.latest_bool === 1;
  const floodActive = floodSensor?.latest_bool === 1;
  const sirenActive = sirenState?.latest_bool === 1;

  const t1Pct = Math.max(0, Math.min(100, tank1?.latest_num ?? 0));
  const t2Pct = Math.max(0, Math.min(100, tank2?.latest_num ?? 0));

  function tankFillColor(pct: number, s?: SensorItem) {
    if (s?.min_crit !== null && s?.min_crit !== undefined && pct <= s.min_crit) return '#ef4444';
    if (s?.min_warn !== null && s?.min_warn !== undefined && pct <= s.min_warn) return '#f59e0b';
    return '#0ea5e9';
  }

  const svgNode = (
    <div className="w-full overflow-x-auto">
      <svg viewBox="0 0 900 290" className={`w-full ${embedded ? '' : 'min-w-[680px]'} h-auto select-none`}>
        {/* Background grid */}
        <rect x="0" y="0" width="900" height="290" rx="10" fill="#f8fafc" />

        {/* Continuous Main Pipework underneath nodes */}
        <path
          d="M 36 135 L 864 135"
          stroke={pumpRunning ? '#0284c7' : '#94a3b8'}
          strokeWidth="8"
          strokeLinecap="round"
          fill="none"
        />
        {/* Branch between Tank 1 & Tank 2 */}
        <path d="M 239 134 L 239 154" stroke="#94a3b8" strokeWidth="6" fill="none" />

          {/* Supply Label */}
          <text x="16" y="96" className="fill-slate-500 text-[11px] font-medium">
            MUNICIPAL / SUPPLY
          </text>

          {/* Inlet Solenoid */}
          {inletValve && (
            <g transform="translate(88, 112)">
              <rect
                x="0"
                y="0"
                width="64"
                height="46"
                rx="8"
                fill={inletOpen ? '#ecfdf5' : '#f1f5f9'}
                stroke={inletOpen ? '#10b981' : '#64748b'}
                strokeWidth="2"
              />
              <circle cx="32" cy="18" r="7" fill={inletOpen ? '#10b981' : '#64748b'} />
              <text x="32" y="39" textAnchor="middle" className="fill-slate-800 text-[10px] font-semibold">
                {inletOpen ? 'INLET OPEN' : 'INLET SHUT'}
              </text>
            </g>
          )}

          {/* Tank 1 */}
          {tank1 && (
            <g transform="translate(175, 28)">
              <rect x="0" y="0" width="128" height="106" rx="8" fill="#ffffff" stroke="#475569" strokeWidth="2.5" />
              <rect
                x="4"
                y={102 - Math.max(4, (t1Pct / 100) * 74)}
                width="120"
                height={Math.max(4, (t1Pct / 100) * 74)}
                rx="4"
                fill={tankFillColor(t1Pct, tank1)}
                fillOpacity="0.82"
              />
              <line x1="2" y1="26" x2="126" y2="26" stroke="#e2e8f0" strokeWidth="1" />
              <text x="64" y="18" textAnchor="middle" className="fill-slate-900 text-[11px] font-bold">
                {tank1.label}
              </text>
              <text x="64" y="64" textAnchor="middle" className="fill-slate-900 text-[20px] font-extrabold">
                {tank1.latest_num !== null ? `${t1Pct.toFixed(1)}%` : '--'}
              </text>
              {tank1.tank_capacity_l && tank1.latest_num !== null && (
                <text x="64" y="84" textAnchor="middle" className="fill-slate-800 text-[10px] font-semibold">
                  {Math.round((t1Pct / 100) * tank1.tank_capacity_l).toLocaleString()} L
                </text>
              )}
            </g>
          )}

          {/* Tank 2 */}
          {tank2 && (
            <g transform="translate(175, 152)">
              <rect x="0" y="0" width="128" height="106" rx="8" fill="#ffffff" stroke="#475569" strokeWidth="2.5" />
              <rect
                x="4"
                y={102 - Math.max(4, (t2Pct / 100) * 74)}
                width="120"
                height={Math.max(4, (t2Pct / 100) * 74)}
                rx="4"
                fill={tankFillColor(t2Pct, tank2)}
                fillOpacity="0.82"
              />
              <line x1="2" y1="26" x2="126" y2="26" stroke="#e2e8f0" strokeWidth="1" />
              <text x="64" y="18" textAnchor="middle" className="fill-slate-900 text-[11px] font-bold">
                {tank2.label}
              </text>
              <text x="64" y="64" textAnchor="middle" className="fill-slate-900 text-[20px] font-extrabold">
                {tank2.latest_num !== null ? `${t2Pct.toFixed(1)}%` : '--'}
              </text>
              {tank2.tank_capacity_l && tank2.latest_num !== null && (
                <text x="64" y="84" textAnchor="middle" className="fill-slate-800 text-[10px] font-semibold">
                  {Math.round((t2Pct / 100) * tank2.tank_capacity_l).toLocaleString()} L
                </text>
              )}
            </g>
          )}

          {/* VSD Pump Node */}
          {(pumpState || pumpPower) && (
            <g transform="translate(360, 74)">
              <rect
                x="0"
                y="0"
                width="136"
                height="122"
                rx="12"
                fill="#ffffff"
                stroke={pumpRunning ? '#0284c7' : '#94a3b8'}
                strokeWidth="2.5"
              />
              <circle
                cx="68"
                cy="48"
                r="24"
                fill={pumpRunning ? '#e0f2fe' : '#f1f5f9'}
                stroke={pumpRunning ? '#0284c7' : '#64748b'}
                strokeWidth="2"
              />
              <path
                d="M 68 30 L 68 66 M 50 48 L 86 48"
                stroke={pumpRunning ? '#0284c7' : '#64748b'}
                strokeWidth="3"
                strokeLinecap="round"
              >
                {pumpRunning && (
                  <animateTransform
                    attributeName="transform"
                    type="rotate"
                    from="0 68 48"
                    to="360 68 48"
                    dur="1.2s"
                    repeatCount="indefinite"
                  />
                )}
              </path>
              <text x="68" y="16" textAnchor="middle" className="fill-slate-800 text-[11px] font-bold">
                VSD PUMP
              </text>
              <text
                x="68"
                y="90"
                textAnchor="middle"
                className={`text-[12px] font-bold ${pumpRunning ? 'fill-sky-700' : 'fill-slate-500'}`}
              >
                {pumpRunning ? 'RUNNING' : 'IDLE'}
                {pumpPower?.latest_num !== null && pumpPower?.latest_num !== undefined
                  ? ` · ${Math.round(pumpPower.latest_num)} W`
                  : ''}
              </text>
              {(pumpVoltage || pumpCurrent) && (
                <text x="68" y="108" textAnchor="middle" className="fill-slate-500 text-[10px]">
                  {[
                    pumpVoltage?.latest_num != null ? `${pumpVoltage.latest_num.toFixed(0)}V` : null,
                    pumpCurrent?.latest_num != null ? `${pumpCurrent.latest_num.toFixed(1)}A` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </text>
              )}
            </g>
          )}

          {/* Outlet Solenoid */}
          {outletValve && (
            <g transform="translate(540, 112)">
              <rect
                x="0"
                y="0"
                width="74"
                height="46"
                rx="8"
                fill={outletOpen ? '#ecfdf5' : '#f1f5f9'}
                stroke={outletOpen ? '#10b981' : '#64748b'}
                strokeWidth="2"
              />
              <circle cx="37" cy="18" r="7" fill={outletOpen ? '#10b981' : '#64748b'} />
              <text x="37" y="39" textAnchor="middle" className="fill-slate-800 text-[10px] font-semibold">
                {outletOpen ? 'OUTLET OPEN' : 'OUTLET SHUT'}
              </text>
            </g>
          )}

          {/* Optional Water Meter */}
          {(waterFlow || waterTotal) && (
            <g transform="translate(650, 96)">
              <rect x="0" y="0" width="102" height="78" rx="8" fill="#ffffff" stroke="#0d9488" strokeWidth="2" />
              <text x="51" y="20" textAnchor="middle" className="fill-teal-800 text-[10px] font-bold">
                WATER METER
              </text>
              <text x="51" y="44" textAnchor="middle" className="fill-slate-900 text-[13px] font-bold">
                {waterFlow?.latest_num != null ? `${waterFlow.latest_num.toFixed(1)} L/m` : '--'}
              </text>
              <text x="51" y="64" textAnchor="middle" className="fill-slate-500 text-[10px]">
                {waterTotal?.latest_num != null ? `${waterTotal.latest_num.toFixed(1)} m³` : ''}
              </text>
            </g>
          )}

          {/* Optional Pressure Meter */}
          {pressure && (
            <g transform="translate(768, 96)">
              <rect x="0" y="0" width="96" height="78" rx="8" fill="#ffffff" stroke="#6366f1" strokeWidth="2" />
              <text x="48" y="20" textAnchor="middle" className="fill-indigo-800 text-[10px] font-bold">
                PRESSURE
              </text>
              <text x="48" y="48" textAnchor="middle" className="fill-slate-900 text-[16px] font-bold">
                {pressure.latest_num != null ? `${pressure.latest_num.toFixed(2)}` : '--'}
              </text>
              <text x="48" y="65" textAnchor="middle" className="fill-slate-500 text-[10px]">
                bar
              </text>
            </g>
          )}

          {/* Building Supply Arrow */}
          <text x="862" y="84" textAnchor="end" className="fill-slate-500 text-[11px] font-medium">
            TO BUILDING →
          </text>
        </svg>
    </div>
  );

  if (embedded) {
    return svgNode;
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Live Plant Flow Schematic</h2>
          <p className="text-xs text-slate-500">Real-time topology reflecting your visible sensors</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {floodSensor && (
            <span
              className={`px-2.5 py-1 rounded-full font-semibold ${
                floodActive
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              Flood Meter: {floodActive ? 'FLOOD DETECTED!' : 'Dry'}
            </span>
          )}
          {sirenState && (
            <span
              className={`px-2.5 py-1 rounded-full font-semibold ${
                sirenActive
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              Siren: {sirenActive ? 'SOUNDING' : 'Standby'}
            </span>
          )}
        </div>
      </div>
      {svgNode}
    </div>
  );
}
