'use client';

import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import { POSITION_STALE_MIN, type CouriersNow, type Route } from '@/lib/deliveries';
import { minutesSince } from '@/lib/orders';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "agora", "há 3 min" */
export const seenLabel = (seenAt: string, now: number) => {
  const m = minutesSince(seenAt, now);
  return m < 1 ? 'agora' : `há ${m} min`;
};

/**
 * Mapa do "Agora": a loja, cada entregador na última posição que a página da rota enviou e as paradas
 * que faltam. Mapa do OpenStreetMap (Leaflet), carregado só no navegador.
 */
export function CouriersMap({ data, now }: { data: CouriersNow; now: number }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const fitted = useRef('');

  // cria o mapa uma vez
  useEffect(() => {
    let alive = true;
    import('leaflet').then((L) => {
      if (!alive || !box.current || map.current) return;
      map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([-14.2, -51.9], 4);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      // os dados podem ter chegado antes do mapa: desenha agora
      box.current.dispatchEvent(new Event('redraw'));
    });
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  // desenha loja, entregadores e paradas a cada atualização
  useEffect(() => {
    let alive = true;
    const draw = () =>
      import('leaflet').then((L) => {
        if (!alive || !map.current || !layer.current) return;
        const g = layer.current;
        g.clearLayers();
        const points: [number, number][] = [];

        if (data.store?.lat != null && data.store.lng != null) {
          const icon = L.divIcon({
            className: '',
            html: '<div style="width:30px;height:30px;border-radius:9px;background:#18181b;color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 2px 6px rgba(0,0,0,.35)">🏪</div>',
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          });
          L.marker([data.store.lat, data.store.lng], { icon, title: data.store.name }).addTo(g).bindTooltip(esc(data.store.name));
          points.push([data.store.lat, data.store.lng]);
        }

        const routes: { route: Route; name: string }[] = [
          ...data.couriers.flatMap((c) => c.routes.map((route) => ({ route, name: c.name }))),
          ...data.unassignedRoutes.map((route) => ({ route, name: 'Sem entregador' })),
        ];

        for (const { route, name } of routes) {
          // paradas que faltam, numeradas na ordem da rota
          route.orders.forEach((o, i) => {
            if (o.lat == null || o.lng == null) return;
            const done = !!o.deliveredAt;
            const icon = L.divIcon({
              className: '',
              html: `<div style="width:24px;height:24px;border-radius:999px;background:${done ? '#a1a1aa' : '#fff'};color:${done ? '#fff' : '#18181b'};border:2px solid ${done ? '#a1a1aa' : '#18181b'};display:flex;align-items:center;justify-content:center;font:600 11px system-ui">${done ? '✓' : i + 1}</div>`,
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            });
            L.marker([o.lat, o.lng], { icon, opacity: done ? 0.6 : 1 })
              .addTo(g)
              .bindTooltip(`${esc(name)} · ${i + 1}ª parada · #${o.number} ${esc(o.customerName)}${done ? ' (entregue)' : ''}`);
            if (!done) points.push([o.lat, o.lng]);
          });

          // entregador
          const p = route.position;
          if (!p) continue;
          const stale = minutesSince(p.seenAt, now) >= POSITION_STALE_MIN;
          const color = stale ? '#71717a' : '#059669';
          const icon = L.divIcon({
            className: '',
            html: `<div style="display:flex;align-items:center;gap:4px;transform:translate(-14px,-14px)"><div style="width:28px;height:28px;border-radius:999px;background:${color};color:#fff;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font-size:14px">🛵</div><span style="background:#fff;border-radius:6px;padding:1px 6px;font:600 11px system-ui;color:#18181b;box-shadow:0 1px 4px rgba(0,0,0,.25);white-space:nowrap">${esc(name)} · ${stale ? 'sem sinal ' : ''}${seenLabel(p.seenAt, now)}</span></div>`,
            iconSize: [0, 0],
          });
          L.marker([p.lat, p.lng], { icon, zIndexOffset: 1000 }).addTo(g);
          if (p.accuracyM && p.accuracyM > 30 && !stale) {
            L.circle([p.lat, p.lng], { radius: p.accuracyM, color, weight: 1, fillOpacity: 0.08 }).addTo(g);
          }
          points.push([p.lat, p.lng]);
        }

        // enquadra quando muda o conjunto de pontos (não briga com o zoom de quem está olhando)
        const key = routes.map((r) => r.route.deliveryId + (r.route.position ? 'p' : '')).join(',');
        if (points.length && key !== fitted.current) {
          fitted.current = key;
          map.current.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 16 });
        }
      });
    const el = box.current;
    draw();
    el?.addEventListener('redraw', draw);
    return () => {
      alive = false;
      el?.removeEventListener('redraw', draw);
    };
  }, [data, now]);

  return <div ref={box} className="z-0 h-80 w-full overflow-hidden rounded-xl ring-1 ring-zinc-200" aria-label="Mapa dos entregadores" />;
}
