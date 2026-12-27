import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { useApp } from '../lib/app';

interface Props {
  position: [number, number] | null;
  stale?: boolean;
  route?: [number, number][];
  height?: number;
}

export function MapView({ position, stale = false, route = [], height = 320 }: Props) {
  const { map_tile_url, map_attribution } = useApp().me.settings;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const framed = useRef('');

  useEffect(() => {
    const m = L.map(el.current!, { center: [20, 0], zoom: 2 });
    L.tileLayer(map_tile_url, { attribution: map_attribution, maxZoom: 19 }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(el.current!);
    return () => { observer.disconnect(); m.remove(); map.current = null; framed.current = ''; };
  }, [map_tile_url, map_attribution]);

  useEffect(() => {
    const m = map.current!;
    const g = layer.current!;
    g.clearLayers();
    const dot = (p: [number, number], color: string, text: string, radius = 6) =>
      L.circleMarker(p, { radius, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).bindTooltip(text).addTo(g);
    if (route.length > 1) {
      L.polyline(route, { color: '#3b82f6', weight: 3 }).addTo(g);
      dot(route[0], '#34d399', 'Route start');
      dot(route[route.length - 1], '#f87171', 'Route end');
    }
    if (position) dot(position, stale ? '#92a3bf' : '#22d3ee', stale ? 'Last known valid location' : 'Current location', 8);
    // Frame once per route; afterwards only follow the marker if it leaves the view.
    const key = `${route.length ? route[0].join() : ''}`;
    if ((position || route.length) && framed.current !== `set${key}`) {
      if (route.length > 1) m.fitBounds(L.latLngBounds(route).pad(0.2), { maxZoom: 17 });
      else m.setView(position ?? route[0], 16);
      framed.current = `set${key}`;
    } else if (position && !stale && !m.getBounds().contains(position)) {
      m.panTo(position);
    }
  }, [position?.[0], position?.[1], stale, route]);

  return (
    <div className="relative">
      <div ref={el} style={{ height }} className="z-0 rounded-lg" aria-label="Map" />
      {!position && !route.length && (
        <div className="pointer-events-none absolute inset-0 z-[500] flex items-center justify-center">
          <span className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-muted">No GPS position available</span>
        </div>
      )}
    </div>
  );
}
