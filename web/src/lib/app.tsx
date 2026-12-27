import { createContext, useCallback, useContext, useEffect, useRef, useState, type DependencyList } from 'react';
import { ApiError } from './api';
import type { Device, Me, Prefs } from './types';

export interface AppState {
  me: Me; devices: Device[]; device: Device | null; selectDevice: (id: number) => void; reload: () => Promise<void>;
}
export const AppContext = createContext<AppState>(null!);
export const useApp = () => useContext(AppContext);

/** Polls while the tab is visible. Keeps the last good data when a request fails. */
export function usePoll<T>(fn: () => Promise<T>, deps: DependencyList, seconds?: number) {
  const [state, setState] = useState<{ data?: T; error?: ApiError; at?: Date; loading: boolean }>({ loading: true });
  const run = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let busy = false;
    setState({ loading: true });
    const tick = async () => {
      window.clearTimeout(timer);
      if (busy) return;
      busy = true;
      try {
        const data = await fn();
        if (alive) setState({ data, at: new Date(), loading: false });
      } catch (e) {
        if (alive) setState((s) => ({ ...s, error: e as ApiError, loading: false }));
      }
      busy = false;
      if (alive && seconds && !document.hidden) timer = window.setTimeout(tick, seconds * 1000);
    };
    const onVisible = () => { if (!document.hidden) void tick(); else window.clearTimeout(timer); };
    document.addEventListener('visibilitychange', onVisible);
    run.current = tick;
    void tick();
    return () => { alive = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, seconds]);
  const refresh = useCallback(() => run.current(), []);
  return { ...state, refresh };
}

type Kind = 'temp' | 'pressure' | 'alt' | 'speed' | 'accel' | 'gyro' | 'deg' | 'dbm' | 'db' | 'num' | 'dist';
export function unit(kind: Kind, p: Prefs): [string, (v: number) => number, number] {
  const imp = p.units === 'imperial';
  switch (kind) {
    case 'temp': return imp ? ['°F', (v) => v * 1.8 + 32, 1] : ['°C', (v) => v, 1];
    case 'pressure': return imp ? ['inHg', (v) => v * 0.02953, 2] : ['hPa', (v) => v, 1];
    case 'alt': return imp ? ['ft', (v) => v * 3.28084, 1] : ['m', (v) => v, 1];
    case 'speed': return imp ? ['mph', (v) => v * 0.621371, 1] : ['km/h', (v) => v, 1];
    case 'dist': return imp ? ['mi', (v) => v / 1609.344, 2] : ['km', (v) => v / 1000, 2];
    case 'accel': return ['m/s²', (v) => v, 2];
    case 'gyro': return ['°/s', (v) => v, 1];
    case 'deg': return ['°', (v) => v, 1];
    case 'dbm': return ['dBm', (v) => v, 0];
    case 'db': return ['dB', (v) => v, 1];
    default: return ['', (v) => v, 0];
  }
}
/** Formats a measurement; null is shown as a dash, never as zero. */
export function fmt(value: number | null | undefined, kind: Kind, p: Prefs, withUnit = true) {
  if (value === null || value === undefined) return '—';
  const [u, conv, digits] = unit(kind, p);
  return `${conv(value).toFixed(digits)}${withUnit && u ? ` ${u}` : ''}`;
}
export function time(iso: string | null | undefined, p: Prefs, short = false) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: p.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    ...(short ? {} : { day: '2-digit', month: 'short' }),
  }).format(new Date(iso));
}
export function duration(s: number | null | undefined) {
  if (s === null || s === undefined) return '—';
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}
