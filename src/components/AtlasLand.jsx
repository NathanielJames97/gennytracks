import React, { useEffect } from 'react';
import L from 'leaflet';
import polylabel from 'polylabel';
import { TileLayer, useMap } from 'react-leaflet';
import { UK_IRELAND_BOUNDS } from '../lib/map-bounds';

// Context labels only. Seat names, identifiers, results and all UK geometry
// come from the selected election. Always keep tile requests opt-in.
const LABELS = [
  ['London', 51.51, -.13, 0, 'capital'], ['Edinburgh', 55.95, -3.19, 0, 'right'],
  ['Belfast', 54.6, -5.93, 0, 'left'], ['Cardiff', 51.48, -3.18, 0, 'left'],
  ['Dublin', 53.35, -6.26, 0, 'left'], ['Manchester', 53.48, -2.24, 0, 'left'],
  ['Birmingham', 52.49, -1.89, 0, 'right'], ['Glasgow', 55.86, -4.25, 5, 'left'],
  ['Newcastle', 54.98, -1.62, 5, 'right'], ['Aberdeen', 57.15, -2.1, 5, 'right'],
  ['Plymouth', 50.38, -4.14, 5, 'left'], ['Norwich', 52.63, 1.3, 5.3, 'right'],
  ['Leeds', 53.8, -1.55, 5.5, 'right'], ['Cork', 51.9, -8.47, 5.8, 'left'],
  ['Inverness', 57.48, -4.22, 5.8, 'left'], ['Bristol', 51.45, -2.59, 6, 'right'],
  ['Southampton', 50.9, -1.4, 6, 'right'], ['Hull', 53.75, -.33, 6, 'right'],
  ['Liverpool', 53.41, -2.99, 7, 'left'], ['Nottingham', 52.95, -1.15, 6.8, 'right'],
  ['Oxford', 51.75, -1.26, 7, 'right'], ['Brighton', 50.82, -.14, 7, 'right'],
  ['Sheffield', 53.38, -1.47, 7, 'right'], ['Cambridge', 52.21, .12, 7, 'right'],
  ['Swansea', 51.62, -3.94, 7, 'left'], ['Dundee', 56.46, -2.97, 7, 'right'],
  ['Derry', 55, -7.32, 7, 'left'], ['York', 53.96, -1.08, 7, 'right'],
  ['North Sea', 56.5, 2.55, 0, 'sea'], ['Atlantic Ocean', 55.6, -12.35, 0, 'sea'],
  ['Irish Sea', 53.54, -4.99, 6.9, 'sea'], ['English Channel', 50.15, -.77, 5.7, 'channel'],
  ['Celtic Sea', 50.62, -8.27, 5.2, 'sea'], ['Ireland', 53.3, -8.4, 5.75, 'country'],
  ['France', 49.48, 2.22, 5.1, 'country'], ['Netherlands', 52.2, 5.66, 5.4, 'country'],
  ['Belgium', 50.7, 4.65, 5.5, 'country'],
];
let land;
function loadLand() {
  if (!land) land = fetch(import.meta.env.BASE_URL + 'atlas-land.geojson')
    .then((res) => res.ok ? res.json() : null)
    .catch(() => { land = null; return null; });
  return land;
}

// Cache anchors against the original feature, never a simplified display path.
// Choose a point on land in the broadest part of each constituency, including
// island seats. A bounding-box centre can land outside a concave constituency.
const anchors = new WeakMap();
export function labelPoint(feature) {
  if (!anchors.has(feature)) {
    const { type, coordinates } = feature.geometry;
    const polygons = type === 'MultiPolygon' ? coordinates : [coordinates];
    let best;
    for (const poly of polygons) {
      const point = polylabel(poly, .00045);
      if (!best || point.distance > best.distance) best = point;
    }
    anchors.set(feature, [best[1], best[0]]);
  }
  return anchors.get(feature);
}

function drawSeats(map, group, layers, selected, visible) {
  const area = map.getBounds();
  const size = map.getSize();
  const candidates = [];
  for (const [id, layer] of layers.current) {
    const bounds = layer.getBounds();
    if (!bounds.intersects(area)) continue;
    const chosen = id === selected;
    const active = !visible || visible.has(id);
    const point = labelPoint(layer.feature);
    const { x, y } = map.latLngToContainerPoint(point);
    const name = layer.feature.properties.name;
    if (!name || x < 8 || y < 16 || x > size.x - 8 || y > size.y - 16) continue;
    const radius = Math.min(90, name.length * 3.45 + 8);
    if (!chosen && (x - radius < 3 || x + radius > size.x - 3)) continue;
    const extent = map.latLngToLayerPoint(bounds.getNorthWest()).distanceTo(map.latLngToLayerPoint(bounds.getSouthEast()));
    if (!chosen && extent < 52) continue;
    candidates.push({ name, point, x, y, radius, chosen, active, extent });
  }
  candidates.sort((a, b) => b.chosen - a.chosen || b.active - a.active || b.extent - a.extent);
  const placed = [];
  for (const next of candidates) {
    const { x, y, radius, chosen, point, name, active } = next;
    if (placed.some((box) => Math.abs(box.x - x) < radius + box.radius && Math.abs(box.y - y) < 48)) continue;
    const el = document.createElement('span');
    el.textContent = name;
    el.setAttribute('aria-hidden', 'true');
    const icon = L.divIcon({ html: el, iconSize: [0, 0], iconAnchor: [0, 0],
      className: 'seat-label' + (chosen ? ' current' : !active || selected ? ' context' : '') });
    L.marker(point, { icon, interactive: false, keyboard: false, alt: '' }).addTo(group);
    placed.push(next);
  }
}

export default function AtlasLand({ streets = false, labels = true, layers, selected, visible }) {
  const map = useMap();
  useEffect(() => {
    if (streets || !map.getContainer) return undefined;
    const group = L.layerGroup().addTo(map);
    let cancelled = false;
    loadLand().then((geo) => {
      if (!cancelled && geo) L.geoJSON(geo, {
        interactive: false, pane: 'tilePane', smoothFactor: .5,
        style: { color: '#c8d3ce', weight: .85, fillColor: '#f8f7ef', fillOpacity: 1 },
      }).addTo(group);
    });
    return () => { cancelled = true; group.remove(); };
  }, [map, streets]);

  useEffect(() => {
    if (streets || !labels || !map.getContainer) return undefined;
    const group = L.layerGroup().addTo(map);
    const draw = () => {
      group.clearLayers();
      const zoom = map.getZoom();
      if (layers && zoom >= 8) return drawSeats(map, group, layers, selected, visible);
      const used = [];
      for (const [name, lat, lng, level, side] of LABELS) {
        if (level > zoom || (zoom > 8 && ['sea', 'country', 'channel'].includes(side))) continue;
        const point = map.latLngToLayerPoint([lat, lng]);
        const width = name.length * (['country', 'sea'].includes(side) ? 11 : 7) + 10;
        const x = point.x + (side === 'left' ? -width : ['right', 'capital'].includes(side) ? 0 : -width / 2);
        if (used.some((box) => Math.abs(box.y - point.y) < 17 && x < box.x + box.width && x + width > box.x)) continue;
        used.push({ x, width, y: point.y });
        const icon = L.divIcon({ className: 'place-label place-' + side, html: '<span>' + name + '</span>',
          iconSize: [0, 0], iconAnchor: [0, 0] });
        L.marker([lat, lng], { icon, interactive: false, keyboard: false, title: '', alt: '' }).addTo(group);
      }
    };
    draw();
    map.on('moveend', draw);
    return () => { map.off('moveend', draw); group.remove(); };
  }, [map, streets, labels, layers, selected, visible]);

  return streets && <TileLayer
    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" bounds={UK_IRELAND_BOUNDS} noWrap keepBuffer={1}
  />;
}
