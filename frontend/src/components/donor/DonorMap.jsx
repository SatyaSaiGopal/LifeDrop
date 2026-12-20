import { Suspense, lazy, useMemo } from 'react';
import Spinner from '../ui/Spinner';

// Leaflet is ~150 kB; keep it out of the main bundle and load it only when a
// map is actually rendered.
const LeafletMap = lazy(() => import('./LeafletMap'));

const MAP_ENABLED = import.meta.env.VITE_MAP_ENABLED !== 'false';

/**
 * Spread markers that share identical coarsened coordinates (e.g. two donors
 * rounded to the same 0.01 deg grid or overlapping the search centre) onto a
 * subtle ~240 m visual ring so every pin remains visible and clickable on PC
 * and mobile without ever leaking exact addresses.
 */
function spreadOverlappingPoints(rawPoints, center) {
  const bucketKey = (lat, lng) => `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const groups = new Map();

  rawPoints.forEach((p, idx) => {
    const key = bucketKey(p.position[0], p.position[1]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ point: p, idx });
  });

  const centerKey = center ? bucketKey(center.latitude, center.longitude) : null;
  const result = new Array(rawPoints.length);

  groups.forEach((items, key) => {
    const collidesWithCenter = Boolean(centerKey && key === centerKey);
    if (items.length === 1 && !collidesWithCenter) {
      result[items[0].idx] = items[0].point;
      return;
    }

    const total = items.length;
    const radiusDeg = 0.0022; // ~240 m visual spread at neighborhood zoom
    items.forEach(({ point, idx }, posIdx) => {
      const [lat, lng] = point.position;
      const angle = (2 * Math.PI * posIdx) / total + Math.PI / 5;
      const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
      result[idx] = {
        ...point,
        position: [lat + radiusDeg * Math.sin(angle), lng + (radiusDeg * Math.cos(angle)) / cosLat],
      };
    });
  });

  return result;
}

/**
 * Interactive map wrapper for both donor discovery and blood request areas.
 * Degrades cleanly if maps are disabled or location coordinates are missing.
 */
export default function DonorMap({
  mode = 'donors',
  center = null,
  donors = [],
  requests = [],
  selectedId = null,
  onSelectDonor,
  onViewDonor,
  onRequestDonor,
  onSelectRequest,
  onViewRequest,
  radiusKm,
  height = '100%',
  className = '',
  showRadius = true,
  showLegend = true,
  showCenterMarker = true,
}) {
  const points = useMemo(() => {
    const raw =
      mode === 'requests'
        ? requests
            .filter((r) => Array.isArray(r.approxLocation) && r.approxLocation.length === 2)
            .map((r) => ({
              id: r.id,
              bloodGroup: r.bloodGroup,
              urgency: r.urgency,
              unitsRequired: r.unitsRequired,
              hospitalName: r.hospitalName,
              city: r.city,
              patientName: r.patientName,
              // approxLocation is [lng, lat]; Leaflet wants [lat, lng].
              position: [r.approxLocation[1], r.approxLocation[0]],
            }))
        : donors
            .filter((d) => Array.isArray(d.approxLocation) && d.approxLocation.length === 2)
            .map((d) => ({
              id: d.id,
              name: d.name,
              bloodGroup: d.bloodGroup,
              distanceKm: d.distanceKm,
              area: d.areaLabel || [d.city, d.state].filter(Boolean).join(', '),
              // approxLocation is [lng, lat]; Leaflet wants [lat, lng].
              position: [d.approxLocation[1], d.approxLocation[0]],
              available: d.available,
              rawDonor: d,
            }));

    return spreadOverlappingPoints(raw, showCenterMarker ? center : null);
  }, [mode, donors, requests, center, showCenterMarker]);

  const centerCoords = useMemo(
    () => (center ? [center.latitude, center.longitude] : null),
    [center?.latitude, center?.longitude]
  );

  if (!MAP_ENABLED) {
    return (
      <MapFallback
        height={height}
        className={className}
        message="The map is disabled in this environment. Results and distances are still shown in the list."
      />
    );
  }

  if (!centerCoords && points.length === 0) {
    return (
      <MapFallback
        height={height}
        className={className}
        message={
          mode === 'requests'
            ? 'No mapped blood request coordinates available for this filter.'
            : 'Set a search location to see donors on the map.'
        }
      />
    );
  }

  return (
    <div className={className} style={{ height }}>
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center rounded-xl border border-ink-200 bg-ink-100">
            <Spinner className="text-ink-400" />
          </div>
        }
      >
        <LeafletMap
          mode={mode}
          center={centerCoords}
          points={points}
          selectedId={selectedId}
          onSelectDonor={onSelectDonor}
          onViewDonor={onViewDonor}
          onRequestDonor={onRequestDonor}
          onSelectRequest={onSelectRequest}
          onViewRequest={onViewRequest}
          radiusKm={radiusKm}
          showRadius={showRadius}
          showLegend={showLegend}
          showCenterMarker={showCenterMarker}
        />
      </Suspense>
    </div>
  );
}

function MapFallback({ height, className, message }) {
  return (
    <div
      className={`flex items-center justify-center rounded-xl border border-dashed border-ink-300 bg-ink-50 p-6 text-center ${className}`}
      style={{ height }}
    >
      <p className="max-w-xs text-sm text-ink-500">{message}</p>
    </div>
  );
}
