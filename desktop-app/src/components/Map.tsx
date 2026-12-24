import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import world from 'world-atlas/countries-50m.json';
import { t } from '../lib/i18n.ts';

export interface Place { id: string; name: string; city: string; latitude: number | null; longitude: number | null }
const atlas = world as unknown as Topology;
const land = feature(atlas, atlas.objects.countries!);
/** Country outlines that ship with the program (Natural Earth, public domain), so the map works without internet. */
export default function Map({ places }: { places: Place[] }) {
  const box = useRef<HTMLDivElement>(null);
  const located = places.filter((p) => p.latitude !== null && p.longitude !== null);
  const key = located.map((p) => p.id).join();
  useEffect(() => {
    const map = L.map(box.current!, { scrollWheelZoom: false, attributionControl: false, maxZoom: 10, minZoom: 2, renderer: L.canvas({ padding: 0.4 }) });
    // Shapes can only be drawn once the map has a position.
    map.setView([20, 10], 2);
    const css = getComputedStyle(document.documentElement);
    L.geoJSON(land, { interactive: false, style: { fillColor: css.getPropertyValue('--surface'), fillOpacity: 1, color: css.getPropertyValue('--control'), weight: 0.8, opacity: 0.7 } }).addTo(map);
    const points = located.map((p) => {
      const at: L.LatLngTuple = [p.latitude!, p.longitude!];
      const popup = document.createElement('span');
      popup.textContent = `${p.name}, ${p.city}`;
      L.circleMarker(at, { radius: 9, color: '#fff', weight: 2, fillColor: '#D93045', fillOpacity: 1 }).bindPopup(popup).bindTooltip(p.city, { permanent: located.length === 1, direction: 'right', offset: [9, 0], className: 'place-name' }).addTo(map);
      return at;
    });
    if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 6, animate: false });
    return () => void map.remove();
  }, [key]);
  return <div ref={box} className="relative h-80 w-full rounded-[26px] lg:sticky lg:top-6 lg:h-120" role="region" aria-label={t('Map')} />;
}
