import { Suspense, lazy, useMemo } from 'react';
import Spinner from '../ui/Spinner';

// Leaflet is ~150 kB; keep it out of the main bundle and load it only when a
// map is actually rendered.
const LeafletMap = lazy(() => import('./LeafletMap'));

const MAP_ENABLED = import.meta.env.VITE_MAP_ENABLED !== 'false';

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
    if (mode === 'requests') {
      return requests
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
        }));
    }

    return donors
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
  }, [mode, donors, requests]);

  if (!MAP_ENABLED) {
    return (
      <MapFallback
        height={height}
        className={className}
        message="The map is disabled in this environment. Results and distances are still shown in the list."
      />
    );
  }

  if (!center && points.length === 0) {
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
          center={center ? [center.latitude, center.longitude] : null}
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
