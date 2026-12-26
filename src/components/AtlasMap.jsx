import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, GeoJSON, useMap } from 'react-leaflet';
import { ChevronDown, Layers, LocateFixed, MapPin, Maximize2, Minimize2, Minus, Plus, Route } from 'lucide-react';
import { MAP_MODES, HELD, NO_DATA, colourFor, num, pct } from '../lib/analysis';
import { canonicalPartyName } from '../lib/parties.mjs';
import { metricText, partyInk } from '../lib/explorer';
import { UK_IRELAND_BOUNDS } from '../lib/map-bounds';
import AtlasLand from './AtlasLand';
import { ViewSwitch } from './Workspace';

export function mapModes(election, metrics) {
  return [
    ...MAP_MODES.filter(({ id }) => id !== 'swing' || (!election.isNotional && election.id !== '2001'))
      .filter(({ id }) => id !== 'majority' || election.marginDataAvailable !== false),
    ...(metrics || []).map((metric) => ({ id: 'census:' + metric.seatKey, label: metric.label, metric })),
  ];
}

export function MapLayerPicker({ mode, modes, onMode }) {
  return <label className="map-layer">
    <Layers /><span>{modes.find((item) => item.id === mode)?.label || 'Winning party'}</span><ChevronDown />
    <select aria-label="Map layer" value={mode} onChange={(e) => onMode(e.target.value)}>
      <optgroup label="Election">
        {modes.filter((item) => !item.metric).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </optgroup>
      {modes.some((item) => item.metric) && <optgroup label="Census">
        {modes.filter((item) => item.metric).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </optgroup>}
    </select>
  </label>;
}

function fill(seat, mode, metric) {
  if (!seat) return NO_DATA;
  if (mode === 'winner') return partyInk(seat.partyGroup, seat.colour);
  if (mode === 'swing') {
    if (seat.resultType === 'hold') return HELD;
    return seat.gainedFrom ? partyInk(canonicalPartyName(seat.gainedFrom), seat.swingColour) : NO_DATA;
  }
  return colourFor(metric ? { ...seat, censusMetric: metric.seatKey, censusDomain: metric.domain } : seat, mode);
}

function Legend({ mode, metric, seats, results, selected, filtered, election, projected }) {
  if (mode === 'winner' && !selected && !filtered && !projected) return null;
  if (mode === 'winner') return <div className="map-key key-count"><MapPin size={16} />
    {selected ? selected.name : num(results.total) + ' of ' + num(seats.length) + ' seats'}</div>;
  if (mode === 'swing') {
    const keys = new Map();
    for (const seat of seats) {
      if (seat.resultType === 'gain' && seat.gainedFrom) keys.set(canonicalPartyName(seat.gainedFrom), fill(seat, mode));
    }
    return <details className="map-key swing-key"><summary>Colour shows previous winner</summary>
      <div><span><i style={{ background: HELD }} />Held</span>
        {[...keys].map(([name, colour]) => <span key={name}><i style={{ background: colour }} />{name}</span>)}</div></details>;
  }
  const ticks = metric?.ticks || { majority: ['1', '30', '1k', '30k+'], turnout: ['35%', '47%', '58%', '70%+'], share: ['25%', '42%', '58%', '75%+'] }[mode];
  if (!ticks) return null;
  const [min, max] = metric?.domain || [0, 1];
  const ramp = Array.from({ length: 11 }, (_, i) => {
    const t = i / 10;
    return fill({ majority: 30000 ** t, turnout: .35 + .35 * t, winnerShare: .25 + .5 * t,
      census: { [metric?.seatKey]: min + (max - min) * t } }, mode, metric);
  });
  return <div className="map-key continuous-key">
    <strong>{metric?.label || (mode === 'majority' ? 'Majority in votes' : MAP_MODES.find((item) => item.id === mode)?.label)}</strong>
    <div className="scale" style={{ background: 'linear-gradient(to right,' + ramp.join(',') + ')' }} />
    <div>{ticks.map((tick) => <span key={tick}>{tick}</span>)}</div>
    {metric && <small>{[...new Set(Object.values(metric.yearByCountry || {}))].join(' / ')} census · {metric.seats} of {election.seats} seats
      {metric.seats < election.seats && <span><i style={{ background: NO_DATA }} />No data</span>}</small>}
  </div>;
}

function zoomTo(map, bounds, selected) {
  if (!map?.getContainer) return;
  const width = map.getSize().x;
  const tall = map.getSize().y > 540;
  map.fitBounds(bounds, {
    animate: false, maxZoom: selected ? 12 : 11,
    paddingTopLeft: selected ? [width * .15, tall ? 80 : 62] : [width > 520 ? 38 : 10, tall && width > 620 ? 20 : 58],
    paddingBottomRight: selected ? [width * .15, tall ? 80 : 62] : [tall && width < 620 ? 62 : width > 520 ? 38 : bounds !== UK_IRELAND_BOUNDS ? 54 : 10, tall ? 36 : 26],
  });
}

function MapView({ layers, visible, selected, commands, focusMap }) {
  const map = useMap();
  // Let a one-finger swipe scroll the page on a phone. Fullscreen restores
  // dragging. Zoom controls and single taps work in either layout.
  useEffect(() => {
    if (!map.getContainer || !window.matchMedia) return undefined;
    const phone = window.matchMedia('(pointer: coarse) and (max-width: 760px)');
    const update = () => {
      if (phone.matches && !focusMap) map.dragging.disable();
      else map.dragging.enable();
    };
    update();
    phone.addEventListener('change', update);
    return () => phone.removeEventListener('change', update);
  }, [map, focusMap]);
  useEffect(() => {
    if (!map.getContainer) return undefined;
    const node = map.getContainer();
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', 'Constituency map. Use the table for a list of results.');
    map.attributionControl?.setPrefix(false);
    const target = L.latLngBounds([]);
    if (selected) {
      const layer = layers.current.get(selected.id);
      if (layer) target.extend(layer.getBounds());
    } else if (visible) {
      for (const id of visible) {
        const layer = layers.current.get(id);
        if (layer) target.extend(layer.getBounds());
      }
    }
    const fit = () => zoomTo(map, target.isValid() ? target : UK_IRELAND_BOUNDS, selected);
    const actions = { zoomIn: () => map.zoomIn(), zoomOut: () => map.zoomOut(), reset: () => zoomTo(map, UK_IRELAND_BOUNDS) };
    commands.current = actions;
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    let frame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { map.invalidateSize({ pan: false }); fit(); });
    });
    observer.observe(node);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [map, commands, layers, visible, selected]);
  return null;
}

function tooltip(seat, { mode, metric, projected }) {
  if (!seat) return '';
  const el = document.createElement('div');
  const line = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    el.appendChild(node);
  };
  line('strong', seat.name);
  line('span', (projected ? 'Projected · ' : '') + seat.partyGroup + ' · ' + pct(seat.winnerShare));
  if (mode !== 'winner') {
    const label = metric?.label || MAP_MODES.find((item) => item.id === mode)?.label;
    line('small', label + ' · ' + metricText(seat, mode, metric));
  } else if (Number.isFinite(seat.majority)) line('small', 'Majority · ' + num(seat.majority) + ' votes');
  return el;
}

function layerStyle(seat, { visible, selected, highlight, metric, mode, streets }) {
  const active = seat && (!visible || visible.has(seat.id));
  const focus = seat && selected?.id === seat.id;
  const muted = !active || (highlight && highlight !== seat?.partyGroup) || (selected && !focus);
  return {
    weight: focus ? 2.6 : .65, color: focus ? '#0b2130' : '#ffffff',
    fillColor: active ? fill(seat, mode, metric) : '#bac7cf',
    fillOpacity: muted ? (active && !highlight ? .34 : .23) : streets ? .63 : .94,
    opacity: muted ? .5 : .95, smoothFactor: .38, lineJoin: 'round',
  };
}

export default function AtlasMap({ election, boundaries, seats, matches, results, selected, highlight, select, projected,
  mode, modes, onMode, setView, filtered }) {
  const [streets, setStreets] = useState(false);
  const [focusMap, setFocusMap] = useState(false);
  const commands = useRef({});
  const layers = useMemo(() => ({ current: new Map() }), [boundaries, election.id]);
  const latest = useRef({});
  const metric = modes.find((item) => item.id === mode)?.metric;
  const byId = useMemo(() => new Map(seats.map((seat) => [seat.id, seat])), [seats]);
  const visible = useMemo(() => filtered ? new Set(matches.map((s) => s.id)) : null, [filtered, matches]);
  latest.current = { selected, highlight, metric, mode, streets, visible, select, byId, projected };

  const each = useCallback((feature, layer) => {
    const id = feature.properties.id;
    layers.current.set(id, layer);
    const current = () => latest.current.byId.get(id);
    const inScope = () => current() && (!latest.current.visible || latest.current.visible.has(id));
    layer.setStyle(layerStyle(current(), latest.current));
    layer.bindTooltip(() => inScope() ? tooltip(current(), latest.current) : '', {
      sticky: true, direction: 'top', offset: [0, -7], className: 'seat-tip',
    });
    layer.on({
      click: () => { if (inScope()) latest.current.select(current()); },
      mouseover: () => {
        if (!inScope()) return;
        layer.setStyle({ weight: 2.15, color: '#112d43', fillOpacity: 1 });
        layer.bringToFront();
      },
      mouseout: () => layer.setStyle(layerStyle(current(), latest.current)),
    });
  }, [layers]);

  useEffect(() => {
    for (const [id, layer] of layers.current) {
      layer.setStyle(layerStyle(byId.get(id), latest.current));
      const path = layer.getElement?.();
      if (path) path.style.pointerEvents = !byId.has(id) || (visible && !visible.has(id)) ? 'none' : '';
    }
    if (selected) layers.current.get(selected.id)?.bringToFront();
  }, [byId, selected, highlight, metric, mode, streets, visible, layers]);

  useEffect(() => {
    if (!focusMap) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFocusMap(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [focusMap]);
  useEffect(() => { setFocusMap(false); }, [selected]);

  return <section id="seat-map" tabIndex="-1" className={'map-stage' + (focusMap ? ' expanded-map' : '')} aria-label="Election map">
    <MapContainer bounds={UK_IRELAND_BOUNDS} maxBounds={[[45, -16], [65, 9]]} maxBoundsViscosity={.85}
      zoomSnap={.1} minZoom={3.4} maxZoom={15} zoomDelta={.75} zoomControl={false} scrollWheelZoom className="leaflet-host">
      <AtlasLand streets={streets} layers={layers} selected={selected?.id} visible={visible} />
      {boundaries && <GeoJSON key={election.id} data={boundaries} onEachFeature={each} />}
      <MapView {...{ layers, visible, selected, commands, focusMap }} />
    </MapContainer>
    <div className="map-tools">
      <ViewSwitch tab="overview" onChange={(tab) => { setFocusMap(false); setView(tab); }} />
      <MapLayerPicker {...{ mode, modes, onMode }} />
    </div>
    <div className="zoom-tools">
      <div>
        <button className="icon-btn" aria-label="Zoom in" title="Zoom in" onClick={() => commands.current.zoomIn?.()}><Plus /></button>
        <button className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => commands.current.zoomOut?.()}><Minus /></button>
      </div>
      <div>
        <button className="icon-btn" aria-label="Fit United Kingdom" title="Fit United Kingdom"
          onClick={() => commands.current.reset?.()}><LocateFixed /></button>
        <button className="icon-btn" aria-label={focusMap ? 'Exit full map' : 'Expand map'} title={focusMap ? 'Exit full map' : 'Expand map'}
          onClick={() => setFocusMap(!focusMap)}>{focusMap ? <Minimize2 /> : <Maximize2 />}</button>
        <button className="icon-btn" aria-label="Street map" title="Street map · OpenStreetMap"
          aria-pressed={streets} onClick={() => setStreets(!streets)}><Route /></button>
      </div>
    </div>
    <Legend {...{ mode, metric, seats, results, selected, filtered, election, projected }} />
    {!streets && <span className="map-credit">Base map · <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a></span>}
  </section>;
}
