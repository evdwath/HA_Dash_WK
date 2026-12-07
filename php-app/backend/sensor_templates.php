<?php
declare(strict_types=1);

function get_water_plant_sensor_templates(): array {
    return [
        ['sensor_key' => 'tank_1_level', 'label' => 'Ultrasonic Tank 1', 'category' => 'water_level', 'data_type' => 'number', 'unit' => '%', 'tank_capacity_l' => 10000, 'min_warn' => 30, 'min_crit' => 15, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 1, 'sort_order' => 10, 'is_enabled' => 1],
        ['sensor_key' => 'tank_2_level', 'label' => 'Ultrasonic Tank 2', 'category' => 'water_level', 'data_type' => 'number', 'unit' => '%', 'tank_capacity_l' => 10000, 'min_warn' => 30, 'min_crit' => 15, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 1, 'sort_order' => 20, 'is_enabled' => 1],
        ['sensor_key' => 'pump_state', 'label' => 'VSD Pump Running', 'category' => 'pump', 'data_type' => 'boolean', 'unit' => '', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 30, 'is_enabled' => 1],
        ['sensor_key' => 'pump_power_w', 'label' => 'VSD Pump Power', 'category' => 'pump', 'data_type' => 'number', 'unit' => 'W', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => 2200, 'max_crit' => 2800, 'spike_filter_enabled' => 0, 'sort_order' => 40, 'is_enabled' => 1],
        ['sensor_key' => 'pump_energy_kwh', 'label' => 'VSD Pump Energy Total', 'category' => 'pump', 'data_type' => 'number', 'unit' => 'kWh', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 50, 'is_enabled' => 1],
        ['sensor_key' => 'pump_voltage_v', 'label' => 'VSD Supply Voltage', 'category' => 'pump', 'data_type' => 'number', 'unit' => 'V', 'tank_capacity_l' => null, 'min_warn' => 205, 'min_crit' => null, 'max_warn' => 250, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 60, 'is_enabled' => 1],
        ['sensor_key' => 'pump_current_a', 'label' => 'VSD Pump Current', 'category' => 'pump', 'data_type' => 'number', 'unit' => 'A', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => 10, 'max_crit' => 13, 'spike_filter_enabled' => 0, 'sort_order' => 70, 'is_enabled' => 1],
        ['sensor_key' => 'solenoid_inlet', 'label' => 'Inlet Solenoid Valve', 'category' => 'valve', 'data_type' => 'boolean', 'unit' => '', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 80, 'is_enabled' => 1],
        ['sensor_key' => 'solenoid_outlet', 'label' => 'Outlet Solenoid Valve', 'category' => 'valve', 'data_type' => 'boolean', 'unit' => '', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 90, 'is_enabled' => 1],
        ['sensor_key' => 'flood_sensor', 'label' => 'Plant Room Flood Meter', 'category' => 'flood', 'data_type' => 'boolean', 'unit' => '', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 100, 'is_enabled' => 1],
        ['sensor_key' => 'siren_state', 'label' => 'Alarm Siren', 'category' => 'siren', 'data_type' => 'boolean', 'unit' => '', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 110, 'is_enabled' => 1],
        ['sensor_key' => 'water_flow_lpm', 'label' => 'Water Meter Flow Rate', 'category' => 'water_meter', 'data_type' => 'number', 'unit' => 'L/min', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => 180, 'max_crit' => 220, 'spike_filter_enabled' => 0, 'sort_order' => 120, 'is_enabled' => 0],
        ['sensor_key' => 'water_total_m3', 'label' => 'Water Meter Totalizer', 'category' => 'water_meter', 'data_type' => 'number', 'unit' => 'm³', 'tank_capacity_l' => null, 'min_warn' => null, 'min_crit' => null, 'max_warn' => null, 'max_crit' => null, 'spike_filter_enabled' => 0, 'sort_order' => 130, 'is_enabled' => 0],
        ['sensor_key' => 'pressure_bar', 'label' => 'Line Pressure Meter', 'category' => 'pressure', 'data_type' => 'number', 'unit' => 'bar', 'tank_capacity_l' => null, 'min_warn' => 1.5, 'min_crit' => 0.8, 'max_warn' => 5.5, 'max_crit' => 6.5, 'spike_filter_enabled' => 0, 'sort_order' => 140, 'is_enabled' => 0],
    ];
}

function seed_site_default_sensors(string $siteId, int $now): void {
    foreach (get_water_plant_sensor_templates() as $tmpl) {
        db_execute(
            'INSERT INTO sensors
             (id, site_id, sensor_key, label, category, data_type, unit, tank_capacity_l,
              min_warn, min_crit, max_warn, max_crit, spike_filter_enabled, sort_order, is_enabled, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                uuid_v4(),
                $siteId,
                $tmpl['sensor_key'],
                $tmpl['label'],
                $tmpl['category'],
                $tmpl['data_type'],
                $tmpl['unit'],
                $tmpl['tank_capacity_l'],
                $tmpl['min_warn'],
                $tmpl['min_crit'],
                $tmpl['max_warn'],
                $tmpl['max_crit'],
                $tmpl['spike_filter_enabled'],
                $tmpl['sort_order'],
                $tmpl['is_enabled'],
                $now,
            ]
        );
    }
}
