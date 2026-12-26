import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { GeoJSON, MapContainer, useMap } from 'react-leaflet';
import AtlasLand from './AtlasLand';
import { partyInk } from '../lib/explorer';
import { canonicalPartyName } from '../lib/parties.mjs';
import { syncMapView } from '../lib/map-sync';
import { regionName } from '../lib/comparison';
import { UK_IRELAND_BOUNDS } from '../lib/map-bounds';


const NO_RESULT = '#596273';
const CHANGE_OUTLINE = '#FFE16B';


function SyncMaps({ side, maps }) {
  const map = useMap();
  useEffect(() => {
    maps.current[side] = map;
    const otherSide = side === 'left' ? 'right' : 'left';
    const sync = () => syncMapView(map, maps.current[otherSide], maps.current);
    map.on('moveend', sync);
    return () => {
      map.off('moveend', sync);
      if (maps.current[side] === map) delete maps.current[side];
    };
  }, [map, maps, side]);
  return null;
}

function ComparisonViewport({ boundaries, seatById, area }) {
  const map = useMap();
  const extent = useMemo(() => {
    if (!area) return UK_IRELAND_BOUNDS;
    let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
    const visit = (coordinates) => {
      if (typeof coordinates[0] === 'number') {
        const [lng, lat] = coordinates;
        south = Math.min(south, lat); north = Math.max(north, lat);
        west = Math.min(west, lng); east = Math.max(east, lng);
      } else coordinates.forEach(visit);
    };
    for (const feature of boundaries.features) {
      const seat = seatById.get(feature.properties.id);
      if (seat && regionName(seat) === area) visit(feature.geometry.coordinates);
    }
    return Number.isFinite(south) ? [[south, west], [north, east]] : UK_IRELAND_BOUNDS;
  }, [boundaries, seatById, area]);
  useEffect(() => { map.fitBounds(extent, { padding: [20, 20], animate: false }); }, [map, extent]);
  useEffect(() => {
    if (!map.getContainer) return;
    map.attributionControl?.setPrefix(false);
    if (typeof ResizeObserver === 'undefined') return;
    let frame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { map.invalidateSize(); map.fitBounds(extent, { padding: [20, 20], animate: false }); });
    });
    observer.observe(map.getContainer());
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [map, extent]);
  return null;
}

function ComparisonMap({ side, election, boundaries, seatById, changedIds, maps, onSelectSeat, area, visibleIds, sameBoundaries }) {
  const onEachFeature = useCallback((feature, layer) => {
    const seat = seatById.get(feature.properties.id);
    const tip = document.createElement('span');
    tip.textContent = [feature.properties.name, seat?.partyGroup].filter(Boolean).join(' · ');
    layer.bindTooltip(tip, { sticky: true, direction: 'top' });
    layer.on('click', () => { if (seat) onSelectSeat(seat, election.id); });
  }, [seatById, onSelectSeat, election.id]);
  const style = useCallback((feature) => {
    const id = feature.properties.id;
    const seat = seatById.get(id);
    const inScope = seat && (!area || regionName(seat) === area) && (!sameBoundaries || !visibleIds || visibleIds.has(id));
    const changed = changedIds.has(id) && inScope;
    return {
      fillColor: seat ? partyInk(seat.partyGroup, seat.colour) : NO_RESULT,
      fillOpacity: inScope ? .91 : .12,
      color: changed ? CHANGE_OUTLINE : '#fff',
      weight: changed ? 1.15 : .4,
    };
  }, [seatById, changedIds, area, visibleIds, sameBoundaries]);

  return (
    <section className="comparison-map-card" aria-label={`${election.label} map`}>
      <h3 className="comparison-map-title">{election.label}</h3>
      <MapContainer bounds={UK_IRELAND_BOUNDS} maxBounds={[[45, -16], [65, 9]]} maxBoundsViscosity={.85}
        zoomSnap={.1} minZoom={3.1} maxZoom={15} scrollWheelZoom={false} className="leaflet-host comparison-leaflet">
        <SyncMaps side={side} maps={maps} />
        <ComparisonViewport boundaries={boundaries} seatById={seatById} area={area} />
        <AtlasLand labels={false} />
        {boundaries && <GeoJSON key={`${election.id}-${election.boundarySetId}`} data={boundaries} style={style} onEachFeature={onEachFeature} />}
      </MapContainer>
    </section>
  );
}

export default function ComparisonMaps({
  election, comparison, boundaries, comparisonBoundaries, seats, comparisonSeats, onSelectSeat, area = '', visibleIds, error,
}) {
  const maps = useRef({});
  const sameBoundaries = Boolean(election?.boundarySetId && comparison?.boundarySetId && election.boundarySetId === comparison.boundarySetId);
  const groupedSource = election?.candidateDataGranularity === 'party-aggregate'
    || comparison?.candidateDataGranularity === 'party-aggregate';
  const changedIds = useMemo(() => {
    if (!sameBoundaries) return new Set();
    const old = new Map((comparisonSeats || []).map((seat) => [seat.id, seat]));
    return new Set((seats || []).filter((seat) => old.has(seat.id)
      && canonicalPartyName(old.get(seat.id).partyGroup) !== canonicalPartyName(seat.partyGroup)).map((seat) => seat.id));
  }, [sameBoundaries, seats, comparisonSeats]);
  const selectedById = useMemo(() => new Map((seats || []).map((seat) => [seat.id, seat])), [seats]);
  const comparisonById = useMemo(() => new Map((comparisonSeats || []).map((seat) => [seat.id, seat])), [comparisonSeats]);

  if (error) return <div className="comparison-map-loading" role="alert">Comparison maps could not be loaded. Choose another election or reload to retry.</div>;
  if (!boundaries || !comparisonBoundaries || !seats || !comparisonSeats) {
    return <div className="comparison-map-loading">Loading comparison maps…</div>;
  }

  return (
    <div className="comparison-map-workspace">
      <div className="comparison-map-pair">
        <ComparisonMap
          side="left" election={comparison} boundaries={comparisonBoundaries}
          seatById={comparisonById} changedIds={changedIds} maps={maps} onSelectSeat={onSelectSeat}
          area={area} visibleIds={visibleIds} sameBoundaries={sameBoundaries}
        />
        <ComparisonMap
          side="right" election={election} boundaries={boundaries}
          seatById={selectedById} changedIds={changedIds} maps={maps} onSelectSeat={onSelectSeat}
          area={area} visibleIds={visibleIds} sameBoundaries={sameBoundaries}
        />
      </div>
      <div className="comparison-map-caption">
        <span>Pan or zoom either map. {groupedSource ? 'Colours show the leading party group.' : 'Colours show the winning party.'}</span>
        {sameBoundaries
          ? <span><i aria-hidden="true" /> Gold outlines show a change of winner.</span>
          : <span>Each map uses its own boundaries.</span>}
        <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>
      </div>
    </div>
  );
}
