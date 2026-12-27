import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { GaugeChart, LineChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { useApp } from '../lib/app';

echarts.use([LineChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, CanvasRenderer]);
const COLORS = ['#22d3ee', '#3b82f6', '#a78bfa', '#34d399', '#fbbf24', '#f87171'];
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function EChart({ option, height, label }: { option: () => Record<string, unknown>; height: number; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<ReturnType<typeof echarts.init>>(null);
  const theme = useApp().me.preferences.theme;
  useEffect(() => {
    const c = (chart.current = echarts.init(el.current!));
    const observer = new ResizeObserver(() => c.resize());
    observer.observe(el.current!);
    return () => { observer.disconnect(); c.dispose(); };
  }, [theme]);
  // Merge updates so the user's zoom survives polling.
  useEffect(() => { chart.current?.setOption(option(), { replaceMerge: ['series'] }); });
  return <div ref={el} style={{ height }} role="img" aria-label={label} />;
}

export interface Series { name: string; data: [string, number | null][]; axis?: number }

export function LineGraph({ series, height = 240, zoom = false, units = [''] }: { series: Series[]; height?: number; zoom?: boolean; units?: string[] }) {
  const tz = useApp().me.preferences.timezone;
  const long = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <EChart height={height} label={`Line chart of ${series.map((s) => s.name).join(', ')}`} option={() => ({
      color: COLORS, animation: false,
      grid: { left: 52, right: units.length > 1 ? 52 : 14, top: 34, bottom: zoom ? 60 : 28 },
      legend: { textStyle: { color: css('--muted') }, top: 0 },
      tooltip: {
        trigger: 'axis', backgroundColor: css('--panel2'), borderColor: css('--line'), textStyle: { color: css('--text') },
        formatter: (ps: { value: [number, number | null]; seriesName: string; marker: string }[]) =>
          [long.format(new Date(ps[0].value[0])), ...ps.map((p) => `${p.marker} ${p.seriesName}: <b>${p.value[1] == null ? '—' : Number(p.value[1].toFixed(2))}</b>`)].join('<br/>'),
      },
      dataZoom: zoom ? [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }] : [],
      xAxis: {
        type: 'time', axisLine: { lineStyle: { color: css('--line') } },
        axisLabel: { color: css('--muted'), hideOverlap: true, formatter: (v: number) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(v) },
      },
      yAxis: units.map((u, i) => ({
        type: 'value', scale: true, name: u, nameTextStyle: { color: css('--muted') }, position: i ? 'right' : 'left',
        axisLabel: { color: css('--muted') }, splitLine: { show: i === 0, lineStyle: { color: css('--line') } },
      })),
      series: series.map((s) => ({ name: s.name, type: 'line', showSymbol: s.data.length < 3, connectNulls: false, yAxisIndex: s.axis ?? 0, lineStyle: { width: 1.8 }, data: s.data })),
    })} />
  );
}

export function Gauge({ value, min, max, unit }: { value: number | null; min: number; max: number; unit: string }) {
  return (
    <EChart height={230} label={value === null ? 'Gauge with no reading' : `Gauge ${value.toFixed(1)} ${unit}`} option={() => ({
      series: [{
        type: 'gauge', min, max, radius: '95%', progress: { show: true, width: 10, itemStyle: { color: COLORS[0] } },
        axisLine: { lineStyle: { width: 10, color: [[1, css('--line')]] } }, axisTick: { show: false },
        splitLine: { length: 6, lineStyle: { color: css('--muted') } }, axisLabel: { color: css('--muted'), distance: 16, fontSize: 10, formatter: (v: number) => String(Math.round(v)) },
        pointer: { show: value !== null, width: 4, itemStyle: { color: COLORS[1] } },
        detail: { formatter: () => (value === null ? 'No data' : `${value.toFixed(1)} ${unit}`), color: css('--text'), fontSize: 20, offsetCenter: [0, '72%'] },
        data: [{ value: value ?? min }],
      }],
    })} />
  );
}
