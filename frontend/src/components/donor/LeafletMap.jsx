import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Interactive Leaflet map for LifeDrop.
 *
 * Uses 100% key-free public tile servers:
 * - Street: OpenStreetMap
 * - Minimal: Esri World Topographic (soft, low-clutter basemap without API keys)
 * - Satellite: Esri World Imagery
 */

const TILE_LAYERS = {
  street: {
    label: 'Street',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  clean: {
    label: 'Minimal',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
};

const URGENCY_COLORS = {
  critical: { fill: '#991b1b', stroke: '#fee2e2', text: '#ffffff' },
  high: { fill: '#dc2626', stroke: '#ffffff', text: '#ffffff' },
  normal: { fill: '#d97706', stroke: '#ffffff', text: '#ffffff' },
  low: { fill: '#475569', stroke: '#ffffff', text: '#ffffff' },
};

/** Crisp SVG teardrop map pin — renders identically and sharply on PC & mobile. */
function donorIcon({ bloodGroup, available, selected }) {
  const negative = bloodGroup?.endsWith('-');
  const fill = selected ? '#7f1d1d' : available ? (negative ? '#fff1f2' : '#dc2626') : '#64748b';
  const stroke = selected ? '#fef2f2' : available && negative ? '#dc2626' : '#ffffff';
  const text = available && negative && !selected ? '#991b1b' : '#ffffff';
  const w = selected ? 38 : 32;
  const h = selected ? 46 : 40;
  const fontSize = (bloodGroup || '').length > 2 ? (selected ? 10.5 : 9) : selected ? 12 : 10.5;

  const halo = selected
    ? `<circle cx="16" cy="14" r="14" fill="none" stroke="#991b1b" stroke-width="2" stroke-opacity="0.35" />`
    : '';

  return L.divIcon({
    className: 'lifedrop-marker',
    html: `<svg class="lifedrop-pin-svg" width="${w}" height="${h}" viewBox="0 0 32 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${halo}
      <path d="M16 2C9.373 2 4 7.373 4 14c0 8.5 12 23 12 23s12-14.5 12-23c0-6.627-5.373-12-12-12Z"
        fill="${fill}" stroke="${stroke}" stroke-width="2.25" stroke-linejoin="round" />
      <text x="16" y="17.5" text-anchor="middle" fill="${text}"
        font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="${fontSize}">${bloodGroup ?? ''}</text>
    </svg>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h - 2],
    popupAnchor: [0, -h + 8],
  });
}

function requestIcon({ bloodGroup, urgency = 'normal', selected }) {
  const palette = URGENCY_COLORS[urgency] || URGENCY_COLORS.normal;
  const w = selected ? 38 : 32;
  const h = selected ? 46 : 40;
  const fontSize = (bloodGroup || '').length > 2 ? (selected ? 10.5 : 9) : selected ? 12 : 10.5;

  return L.divIcon({
    className: 'lifedrop-request-marker',
    html: `<svg class="lifedrop-pin-svg" width="${w}" height="${h}" viewBox="0 0 32 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M16 2C9.373 2 4 7.373 4 14c0 8.5 12 23 12 23s12-14.5 12-23c0-6.627-5.373-12-12-12Z"
        fill="${palette.fill}" stroke="${selected ? '#111827' : palette.stroke}" stroke-width="2.25" stroke-linejoin="round" />
      <text x="16" y="17.5" text-anchor="middle" fill="${palette.text}"
        font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="${fontSize}">${bloodGroup ?? ''}</text>
    </svg>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h - 2],
    popupAnchor: [0, -h + 8],
  });
}

const centerIcon = L.divIcon({
  className: 'lifedrop-center',
  html: `<svg class="lifedrop-pin-svg" width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#0f766e" fill-opacity="0.22" />
    <circle cx="12" cy="12" r="6" fill="#0f766e" stroke="#ffffff" stroke-width="2.5" />
  </svg>`,
  iconSize: [24, 24],
  iconAnchor: [12, 12],
  popupAnchor: [0, -10],
});

/** Compute bounding coordinates for a radius circle in kilometres. */
function radiusBounds([lat, lng], radiusKm) {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return L.latLngBounds([
    [lat - latDelta, lng - lngDelta],
    [lat + latDelta, lng + lngDelta],
  ]);
}

/** Auto-fit viewport to points/center and keep Leaflet aligned across PC resizes. */
function ViewportController({ center, points, radiusKm, selectedId, fitTrigger, fitMode }) {
  const map = useMap();
  const lastSelected = useRef(null);

  useEffect(() => {
    const container = map.getContainer();
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    let rafId = null;
    const observer = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    });
    observer.observe(container);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [map]);

  const coordsKey = `${center?.[0] ?? ''},${center?.[1] ?? ''}|${points.map((p) => p.id).join(',')}|${fitTrigger}|${fitMode}`;

  useEffect(() => {
    if (fitMode === 'radius' && center && radiusKm) {
      map.fitBounds(radiusBounds(center, radiusKm), { padding: [24, 24], animate: true });
      return;
    }

    const coords = [];
    if (center) coords.push(center);
    points.forEach((p) => {
      if (Array.isArray(p.position)) coords.push(p.position);
    });

    if (coords.length > 1) {
      map.fitBounds(L.latLngBounds(coords), { padding: [46, 46], maxZoom: 13, animate: true });
    } else if (coords.length === 1) {
      map.setView(coords[0], radiusKm ? Math.max(10, Math.min(13, Math.round(14 - Math.log2(Math.max(1, radiusKm))))) : 13, {
        animate: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordsKey]);

  useEffect(() => {
    if (!selectedId || selectedId === lastSelected.current) return;
    const point = points.find((p) => p.id === selectedId);
    if (point) {
      map.panTo(point.position, { animate: true, duration: 0.45 });
      lastSelected.current = selectedId;
    }
  }, [selectedId, points, map]);

  return null;
}

export default function LeafletMap({
  mode = 'donors',
  center,
  points = [],
  selectedId = null,
  onSelectDonor,
  onViewDonor,
  onRequestDonor,
  onSelectRequest,
  onViewRequest,
  radiusKm,
  showRadius = true,
  showLegend = true,
  showCenterMarker = true,
}) {
  const [tileKey, setTileKey] = useState('street');
  const [fitMode, setFitMode] = useState('points'); // 'points' | 'radius'
  const [fitTrigger, setFitTrigger] = useState(0);

  const activeTile = TILE_LAYERS[tileKey] || TILE_LAYERS.street;

  const initialCenter = useMemo(() => {
    if (center) return center;
    if (points.length > 0) return points[0].position;
    return [16.5449, 81.5212];
  }, [center, points]);

  const icons = useMemo(
    () =>
      points.reduce((acc, point) => {
        const selected = point.id === selectedId;
        acc[point.id] =
          mode === 'requests'
            ? requestIcon({ bloodGroup: point.bloodGroup, urgency: point.urgency, selected })
            : donorIcon({ bloodGroup: point.bloodGroup, available: point.available, selected });
        return acc;
      }, {}),
    [points, selectedId, mode]
  );

  const selectedPoint = useMemo(
    () => (selectedId ? points.find((p) => p.id === selectedId) || null : null),
    [points, selectedId]
  );

  const availableCount = useMemo(() => points.filter((p) => p.available).length, [points]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-ink-200 bg-ink-100">
      <MapContainer
        center={initialCenter}
        zoom={12}
        scrollWheelZoom
        className="h-full w-full"
        attributionControl
      >
        <TileLayer
          key={tileKey}
          url={activeTile.url}
          attribution={activeTile.attribution}
          maxZoom={activeTile.maxZoom}
        />

        <ViewportController
          center={center}
          points={points}
          radiusKm={radiusKm}
          selectedId={selectedId}
          fitTrigger={fitTrigger}
          fitMode={fitMode}
        />

        {/* Dual concentric radius visualization */}
        {center && showRadius && radiusKm ? (
          <>
            <Circle
              center={center}
              radius={radiusKm * 1000}
              pathOptions={{
                color: '#c81e1e',
                weight: 1.75,
                dashArray: '6 5',
                fillColor: '#c81e1e',
                fillOpacity: 0.05,
              }}
            />
            {radiusKm >= 10 && (
              <Circle
                center={center}
                radius={(radiusKm / 2) * 1000}
                pathOptions={{
                  color: '#0f766e',
                  weight: 1,
                  dashArray: '3 5',
                  fillColor: '#0f766e',
                  fillOpacity: 0.02,
                }}
              />
            )}
          </>
        ) : null}

        {/* Dashed line connecting search centre to selected donor */}
        {center && selectedPoint && (
          <Polyline
            positions={[center, selectedPoint.position]}
            pathOptions={{ color: '#dc2626', weight: 2.25, dashArray: '6 6', opacity: 0.85 }}
          >
            {selectedPoint.distanceKm != null && (
              <Tooltip permanent direction="center" className="lifedrop-distance-tooltip">
                {selectedPoint.distanceKm < 1
                  ? `${Math.round(selectedPoint.distanceKm * 1000)} m`
                  : `${selectedPoint.distanceKm} km`}
              </Tooltip>
            )}
          </Polyline>
        )}

        {/* Search centre */}
        {center && showCenterMarker && (
          <Marker position={center} icon={centerIcon}>
            <Tooltip direction="top" offset={[0, -10]} className="lifedrop-hover-tooltip">
              Search centre
            </Tooltip>
            <Popup>
              <div className="min-w-[8rem]">
                <p className="text-xs font-semibold text-ink-900">
                  {mode === 'requests' ? 'Hospital approximate area' : 'Search centre'}
                </p>
                {radiusKm && (
                  <p className="mt-0.5 text-[11px] text-ink-500">Showing matches within {radiusKm} km</p>
                )}
              </div>
            </Popup>
          </Marker>
        )}

        {/* Plotted donor or request markers */}
        {points.map((point) => {
          const isSelected = point.id === selectedId;
          return (
            <Marker
              key={point.id}
              position={point.position}
              icon={icons[point.id]}
              zIndexOffset={isSelected ? 1000 : point.available ? 100 : 0}
              eventHandlers={{
                click: () => {
                  if (mode === 'requests') onSelectRequest?.(point.id);
                  else onSelectDonor?.(point.id);
                },
              }}
              keyboard
              title={
                mode === 'requests'
                  ? `${point.bloodGroup} · ${point.hospitalName}`
                  : `${point.name}, ${point.bloodGroup}`
              }
            >
              <Tooltip direction="top" offset={[0, -34]} className="lifedrop-hover-tooltip">
                {mode === 'requests'
                  ? `${point.bloodGroup} · ${point.unitsRequired}u · ${point.hospitalName}`
                  : `${point.name} · ${point.bloodGroup}${
                      point.distanceKm != null
                        ? ` (${point.distanceKm < 1 ? `${Math.round(point.distanceKm * 1000)} m` : `${point.distanceKm} km`})`
                        : ''
                    }`}
              </Tooltip>
              <Popup>
                {mode === 'requests' ? (
                  <div className="min-w-[12.5rem] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-md bg-brand-600 px-2 py-0.5 text-xs font-bold text-white">
                        {point.bloodGroup}
                      </span>
                      <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-ink-700">
                        {point.urgency || 'normal'}
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-ink-900">
                        {point.unitsRequired} unit{point.unitsRequired === 1 ? '' : 's'} needed
                      </p>
                      <p className="mt-0.5 text-xs text-ink-600">
                        {point.hospitalName}
                        {point.city ? `, ${point.city}` : ''}
                      </p>
                      {point.patientName && (
                        <p className="mt-0.5 text-[11px] text-ink-500">Patient: {point.patientName}</p>
                      )}
                    </div>
                    {onViewRequest && (
                      <button
                        type="button"
                        onClick={() => onViewRequest(point.id)}
                        className="w-full rounded-md bg-brand-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                      >
                        View request details
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="min-w-[13rem] space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink-900">{point.name}</p>
                        {point.area && <p className="truncate text-xs text-ink-500">{point.area}</p>}
                      </div>
                      <span className="shrink-0 rounded-md bg-brand-600 px-2 py-0.5 text-xs font-bold text-white">
                        {point.bloodGroup}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                          point.available ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-600'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${point.available ? 'bg-emerald-500' : 'bg-ink-400'}`}
                        />
                        {point.available ? 'Available' : 'Unavailable'}
                      </span>
                      {point.distanceKm != null && (
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-800">
                          {point.distanceKm < 1
                            ? `${Math.round(point.distanceKm * 1000)} m away`
                            : `${point.distanceKm} km away`}
                        </span>
                      )}
                    </div>

                    {(onViewDonor || onRequestDonor) && (
                      <div className="flex gap-1.5 pt-1">
                        {onViewDonor && (
                          <button
                            type="button"
                            onClick={() => onViewDonor(point.id)}
                            className="flex-1 rounded-md border border-ink-300 bg-white px-2 py-1 text-xs font-semibold text-ink-700 hover:bg-ink-50"
                          >
                            Profile
                          </button>
                        )}
                        {onRequestDonor && point.rawDonor && !point.rawDonor.isSelf && (
                          <button
                            type="button"
                            onClick={() => onRequestDonor(point.rawDonor)}
                            className="flex-1 rounded-md bg-brand-600 px-2 py-1 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            Request
                          </button>
                        )}
                      </div>
                    )}

                    <p className="text-[10px] text-ink-400">Approximate area shown for privacy</p>
                  </div>
                )}
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {/* Top-right floating map controls: Tile Layer + Fit Actions */}
      <div className="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex flex-col items-end gap-1.5">
        <div
          className="pointer-events-auto inline-flex rounded-lg border border-ink-200 bg-white/95 p-0.5 shadow-sm backdrop-blur"
          role="group"
          aria-label="Map style"
        >
          {Object.entries(TILE_LAYERS).map(([key, layer]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTileKey(key)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                tileKey === key ? 'bg-ink-900 text-white' : 'text-ink-600 hover:bg-ink-100'
              }`}
            >
              {layer.label}
            </button>
          ))}
        </div>

        <div className="pointer-events-auto flex gap-1">
          <button
            type="button"
            onClick={() => {
              setFitMode('points');
              setFitTrigger((n) => n + 1);
            }}
            className="rounded-lg border border-ink-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-ink-700 shadow-sm backdrop-blur hover:bg-ink-50"
            title="Zoom to plotted pins"
          >
            Fit pins
          </button>
          {center && showRadius && radiusKm && (
            <button
              type="button"
              onClick={() => {
                setFitMode('radius');
                setFitTrigger((n) => n + 1);
              }}
              className="rounded-lg border border-ink-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-ink-700 shadow-sm backdrop-blur hover:bg-ink-50"
              title={`Zoom to full ${radiusKm} km search zone`}
            >
              {radiusKm} km zone
            </button>
          )}
        </div>
      </div>

      {/* Bottom-left legend HUD */}
      {showLegend && (
        <div className="pointer-events-none absolute bottom-5 left-2.5 z-[400] max-w-[calc(100%-5rem)]">
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-ink-200 bg-white/95 px-2.5 py-1.5 text-[11px] text-ink-700 shadow-sm backdrop-blur">
            {mode === 'requests' ? (
              <>
                <span className="inline-flex items-center gap-1 font-medium">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#991b1b]" /> Critical
                </span>
                <span className="inline-flex items-center gap-1 font-medium">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#dc2626]" /> High
                </span>
                <span className="inline-flex items-center gap-1 font-medium">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#d97706]" /> Normal
                </span>
                {points.length > 0 && (
                  <span className="border-l border-ink-200 pl-2 font-semibold text-ink-900">
                    {points.length} mapped
                  </span>
                )}
              </>
            ) : (
              <>
                {center && showCenterMarker && (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Center
                  </span>
                )}
                <span className="inline-flex items-center gap-1 font-medium">
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-600" /> Available ({availableCount})
                </span>
                {points.length - availableCount > 0 && (
                  <span className="inline-flex items-center gap-1 font-medium text-ink-500">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Unavailable (
                    {points.length - availableCount})
                  </span>
                )}
                {showRadius && radiusKm && (
                  <span className="hidden items-center gap-1 text-brand-700 sm:inline-flex">
                    <span className="h-2.5 w-2.5 rounded-full border border-dashed border-brand-600" /> {radiusKm} km
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
