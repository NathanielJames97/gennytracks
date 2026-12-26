import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MapContainer, useMap } from 'react-leaflet';
import { UK_IRELAND_BOUNDS } from '../lib/map-bounds';
import { labelPoint } from './AtlasLand';

export const optionLetter = (index) => String.fromCharCode(65 + index);

// A locator, using the actual archived constituencies. All options have the
// same appearance until a learner makes a choice, even after the reveal.
function Locator({ boundaries, options, choice, choose, regional }) {
  const map = useMap();
  const latest = useRef(choose);
  const markers = useRef([]);
  latest.current = choose;
  useEffect(() => {
    if (!map?.getContainer || !boundaries?.features?.length) return;
    const selections = new Map(options.map((item, i) => [item.id, i]));
    const group = L.layerGroup().addTo(map);
    const bounds = L.latLngBounds([]);
    const active = [];
    const paint = L.geoJSON(boundaries, {
      style: (feature) => selections.has(feature.properties.id)
        ? { color: '#215965', weight: 1.5, fillColor: '#80c5b6', fillOpacity: 1 }
        : { color: '#b0c6c5', weight: .55, fillColor: '#fbfcf6', fillOpacity: 1 },
      interactive: false,
      onEachFeature(feature, layer) {
        const index = selections.get(feature.properties.id);
        if (index === undefined || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) return;
        bounds.extend(layer.getBounds());
        active.push({ index, point: labelPoint(feature), layer });
      },
    });
    group.addLayer(paint);
    const fit = () => {
      map.invalidateSize(false);
      if (!map.getSize().x || !map.getSize().y) return;
      const area = regional && bounds.isValid() ? bounds : UK_IRELAND_BOUNDS;
      map.fitBounds(area, { animate: false, padding: regional ? [18, 18] : [7, 4], maxZoom: 11 });
    };
    fit();
    active.forEach(({ index, point, layer }) => {
      const item = options[index];
      const icon = L.divIcon({ className: 'activity-marker', html: optionLetter(index), iconSize: [29, 29] });
      const marker = L.marker(point, { icon, keyboard: false, title: item.name, riseOnHover: true });
      group.addLayer(marker);
      layer.bringToFront();
      marker.on('click', () => latest.current?.(item.id));
      markers.current.push({ marker, id: item.id });
    });
    const observer = typeof ResizeObserver === 'function' && new ResizeObserver(fit);
    if (observer) observer.observe(map.getContainer());
    return () => {
      if (observer) observer.disconnect();
      map.removeLayer(group);
      markers.current = [];
    };
  }, [map, boundaries, options, regional]);
  useEffect(() => {
    markers.current.forEach(({ marker, id }) => {
      marker.getElement()?.classList.toggle('selected', id === choice);
      marker.setZIndexOffset(id === choice ? 500 : 0);
    });
  }, [choice, options]);
  return null;
}

export default function TeachingMap(props) {
  if (!props.boundaries?.features?.length) return null;
  return <figure className="teaching-map">
    <MapContainer className="activity-map" bounds={UK_IRELAND_BOUNDS} zoomControl={false} scrollWheelZoom={false} preferCanvas
      zoomSnap={.05} attributionControl={false} doubleClickZoom={false} dragging={false} keyboard={false} touchZoom={false} boxZoom={false}>
      <Locator {...props} />
    </MapContainer>
    <figcaption>{props.regional ? 'Hull and East Yorkshire' : 'United Kingdom'} · 2024 boundaries</figcaption>
  </figure>;
}
