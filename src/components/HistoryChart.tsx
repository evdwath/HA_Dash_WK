'use client';

import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

export interface ChartSeriesItem {
  sensor_id: string;
  sensor_key: string;
  label: string;
  category: string;
  data_type: string;
  unit: string;
  points: Array<{ ts: number; val: number }>;
}

interface HistoryChartProps {
  series: ChartSeriesItem[];
  height?: number;
}

const PALETTE = ['#0284c7', '#0d9488', '#ea580c', '#7c3aed', '#e11d48', '#16a34a', '#d97706', '#4f46e5'];

export default function HistoryChart({ series, height = 360 }: HistoryChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!chartRef.current) {
      chartRef.current = echarts.init(containerRef.current);
    }
    const chart = chartRef.current;

    const echartsSeries = series.map((s, idx) => {
      const useRightAxis =
        s.unit === 'W' || s.unit === 'kWh' || s.unit === 'L/min' || s.unit === 'm³' || s.unit === 'A' || s.unit === 'V';

      return {
        name: s.unit ? `${s.label} (${s.unit})` : s.label,
        type: 'line' as const,
        yAxisIndex: useRightAxis ? 1 : 0,
        smooth: s.data_type === 'number',
        step: s.data_type === 'boolean' ? ('end' as const) : false,
        showSymbol: false,
        lineStyle: { width: 2 },
        color: PALETTE[idx % PALETTE.length],
        data: s.points.map((p) => [p.ts, s.data_type === 'boolean' ? p.val * 100 : p.val]),
      };
    });

    chart.setOption(
      {
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'cross' },
        },
        legend: {
          type: 'scroll',
          top: 0,
        },
        grid: {
          left: 48,
          right: 54,
          top: 42,
          bottom: 54,
        },
        xAxis: {
          type: 'time',
          boundaryGap: false,
        },
        yAxis: [
          {
            type: 'value',
            name: '% / bar / State',
            splitLine: { lineStyle: { color: '#f1f5f9' } },
          },
          {
            type: 'value',
            name: 'Power / Flow',
            splitLine: { show: false },
          },
        ],
        dataZoom: [
          { type: 'inside' },
          { type: 'slider', height: 18, bottom: 8 },
        ],
        series: echartsSeries,
      },
      true
    );

    const handleResize = () => chart.resize();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [series]);

  useEffect(() => {
    return () => {
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  return <div ref={containerRef} style={{ height }} className="w-full" />;
}
