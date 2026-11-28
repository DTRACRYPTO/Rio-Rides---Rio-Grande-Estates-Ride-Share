import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {Bus, Compass, Layers, Navigation, Route as RouteIcon, WifiOff} from 'lucide-react';
import {
  DriverTelemetry,
  LOCAL_PICKUP_PRESETS,
  RideRecord,
  RideStatus,
  VEGUITA_CENTER,
  ZONE_PRESETS,
} from '../types';

interface RouteMetrics {
  distanceMiles: number;
  durationMinutes: number;
  pathCoords: google.maps.LatLngLiteral[];
}

interface TransitCorridorMeta {
  id: 'veguita_belen' | 'belen_abq';
  label: string;
  fareLabel: string;
  color: string;
  origin: google.maps.LatLngLiteral;
  destination: google.maps.LatLngLiteral;
}

interface CorridorStats {
  distanceMiles: number;
  durationMinutes: number;
}

const TRANSIT_CORRIDORS: TransitCorridorMeta[] = [
  {
    id: 'veguita_belen',
    label: 'Veguita → Belen Line',
    fareLabel: '$55 · +$5/extra',
    color: '#C25E28',
    origin: VEGUITA_CENTER,
    destination: {
      lat: ZONE_PRESETS.belen.defaultDropoff.lat,
      lng: ZONE_PRESETS.belen.defaultDropoff.lng,
    },
  },
  {
    id: 'belen_abq',
    label: 'Belen → Albuquerque Express',
    fareLabel: '$120 · +$5/extra',
    color: '#1D4ED8',
    origin: {
      lat: ZONE_PRESETS.belen.defaultDropoff.lat,
      lng: ZONE_PRESETS.belen.defaultDropoff.lng,
    },
    destination: {
      lat: ZONE_PRESETS.albuquerque.defaultDropoff.lat,
      lng: ZONE_PRESETS.albuquerque.defaultDropoff.lng,
    },
  },
];

interface TransitHubStop {
  id: string;
  name: string;
  subtitle: string;
  fareBadge: string;
  color: string;
  position: google.maps.LatLngLiteral;
}

const TRANSIT_HUB_STOPS: TransitHubStop[] = [
  {
    id: 'hub_rge',
    name: 'Rio Grande Estates & Veguita Hub',
    subtitle: 'Local Subdivision Zone · NM-304',
    fareBadge: '$25 Local',
    color: '#0D7377',
    position: {
      lat: LOCAL_PICKUP_PRESETS[0].lat,
      lng: LOCAL_PICKUP_PRESETS[0].lng,
    },
  },
  {
    id: 'hub_belen',
    name: 'Belen Rail Runner Station',
    subtitle: 'Belen & Jarales Primary Corridor',
    fareBadge: '$55 Hub',
    color: '#C25E28',
    position: {
      lat: ZONE_PRESETS.belen.defaultDropoff.lat,
      lng: ZONE_PRESETS.belen.defaultDropoff.lng,
    },
  },
  {
    id: 'hub_abq',
    name: 'Albuquerque Metro & Sunport',
    subtitle: 'I-25 Express Terminus',
    fareBadge: '$120 Express',
    color: '#1D4ED8',
    position: {
      lat: ZONE_PRESETS.albuquerque.defaultDropoff.lat,
      lng: ZONE_PRESETS.albuquerque.defaultDropoff.lng,
    },
  },
];

interface LiveTrackingMapProps {
  pickup: {address: string; lat: number; lng: number};
  dropoff: {address: string; lat: number; lng: number};
  activeRide: RideRecord | null;
  liveDrivers: DriverTelemetry[];
  onRouteComputed?: (metrics: {distanceMiles: number; durationMinutes: number}) => void;
  hasMapsApiKey: boolean;
}

function useAdvancedMarkerRef() {
  const [marker, setMarker] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const refCallback = useCallback((m: google.maps.marker.AdvancedMarkerElement | null) => {
    setMarker(m);
  }, []);
  return [refCallback, marker] as const;
}

const RioRidesTransitLayer: React.FC<{
  visible: boolean;
  focusCorridorId: 'veguita_belen' | 'belen_abq' | 'all' | null;
  onCorridorStats: (stats: Record<string, CorridorStats>) => void;
  onFocusHandled: () => void;
}> = ({visible, focusCorridorId, onCorridorStats, onFocusHandled}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const corridorPolylinesRef = useRef<Record<string, google.maps.Polyline[]>>({});
  const corridorBoundsRef = useRef<Record<string, google.maps.LatLngBounds>>({});
  const computedRef = useRef(false);

  // Compute primary Rio Rides transit routes once using modern Route.computeRoutes()
  useEffect(() => {
    if (!routesLib || !map || computedRef.current) return;
    computedRef.current = true;

    let cancelled = false;
    const statsCollected: Record<string, CorridorStats> = {};

    const routeClient = routesLib.Route as unknown as {
      computeRoutes: (req: unknown) => Promise<{
        routes: Array<{
          createPolylines: () => google.maps.Polyline[];
          viewport?: google.maps.LatLngBounds;
          distanceMeters?: number;
          durationMillis?: number;
        }>;
      }>;
    };

    Promise.all(
      TRANSIT_CORRIDORS.map(async (corridor) => {
        try {
          const {routes} = await routeClient.computeRoutes({
            origin: corridor.origin,
            destination: corridor.destination,
            travelMode: 'DRIVING' as const,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
          });
          if (cancelled || !routes || routes.length === 0) return;

          const primary = routes[0];
          const basePolylines = primary.createPolylines();
          const casingPolylines = primary.createPolylines();
          const allLayers: google.maps.Polyline[] = [];

          casingPolylines.forEach((p) => {
            p.setOptions({
              strokeColor: '#FFFFFF',
              strokeWeight: 9,
              strokeOpacity: 0.85,
              zIndex: 1,
              clickable: false,
            });
            p.setMap(visible ? map : null);
            allLayers.push(p);
          });

          basePolylines.forEach((p) => {
            p.setOptions({
              strokeColor: corridor.color,
              strokeWeight: 4.5,
              strokeOpacity: 0.88,
              zIndex: 2,
              clickable: false,
            });
            p.setMap(visible ? map : null);
            allLayers.push(p);
          });

          corridorPolylinesRef.current[corridor.id] = allLayers;
          if (primary.viewport) {
            corridorBoundsRef.current[corridor.id] = primary.viewport;
          }

          statsCollected[corridor.id] = {
            distanceMiles: (primary.distanceMeters ?? 0) / 1609.344,
            durationMinutes: Math.max(1, Math.round((primary.durationMillis ?? 0) / 60000)),
          };
        } catch (err) {
          const msg = String((err as {message?: string})?.message || err || '');
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('429')
          ) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }
      })
    ).then(() => {
      if (!cancelled && Object.keys(statsCollected).length > 0) {
        onCorridorStats(statsCollected);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, visible, onCorridorStats]);

  // Toggle visibility without re-fetching routes
  useEffect(() => {
    if (!map) return;
    Object.values(corridorPolylinesRef.current).forEach((list) => {
      list.forEach((p) => p.setMap(visible ? map : null));
    });
  }, [map, visible]);

  // Cleanup polylines on unmount
  useEffect(() => {
    return () => {
      Object.values(corridorPolylinesRef.current).forEach((list) => {
        list.forEach((p) => p.setMap(null));
      });
      corridorPolylinesRef.current = {};
    };
  }, []);

  // Optional corridor focus from transit overlay controls
  useEffect(() => {
    if (!map || !focusCorridorId) return;
    if (focusCorridorId === 'all') {
      const vb = corridorBoundsRef.current.veguita_belen;
      const ba = corridorBoundsRef.current.belen_abq;
      if (vb && ba && typeof google !== 'undefined' && google.maps?.LatLngBounds) {
        const combined = new google.maps.LatLngBounds();
        combined.extend(vb.getNorthEast());
        combined.extend(vb.getSouthWest());
        combined.extend(ba.getNorthEast());
        combined.extend(ba.getSouthWest());
        map.fitBounds(combined, {top: 48, right: 48, bottom: 48, left: 48});
      }
    } else {
      const target = corridorBoundsRef.current[focusCorridorId];
      if (target) {
        map.fitBounds(target, {top: 48, right: 48, bottom: 48, left: 48});
      }
    }
    onFocusHandled();
  }, [map, focusCorridorId, onFocusHandled]);

  return null;
};

const TransitHubMarker: React.FC<{stop: TransitHubStop}> = ({stop}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={stop.position}
        onClick={() => setOpen(true)}
        title={stop.name}
        zIndex={3}
      >
        <div className="bg-white/95 border border-[#E5E0D8] rounded-lg px-2 py-1 shadow-sm flex items-center gap-1.5 text-[11px] font-semibold text-zinc-900 whitespace-nowrap">
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{backgroundColor: stop.color}}
          />
          <span>{stop.fareBadge}</span>
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)}>
          <div className="p-1 text-xs space-y-0.5 text-zinc-800">
            <div className="font-semibold text-zinc-900">{stop.name}</div>
            <div className="text-zinc-600">{stop.subtitle}</div>
            <div className="font-mono font-semibold" style={{color: stop.color}}>
              {stop.fareBadge}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const RoutePolylineLayer: React.FC<{
  pickup: {lat: number; lng: number};
  dropoff: {lat: number; lng: number};
  onRouteReady: (metrics: RouteMetrics) => void;
}> = ({pickup, dropoff, onRouteReady}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!routesLib || !map) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const request = {
      origin: {lat: pickup.lat, lng: pickup.lng},
      destination: {lat: dropoff.lat, lng: dropoff.lng},
      travelMode: 'DRIVING' as const,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    let cancelled = false;

    (routesLib.Route as unknown as {
      computeRoutes: (req: unknown) => Promise<{routes: Array<{
        createPolylines: () => google.maps.Polyline[];
        viewport?: google.maps.LatLngBounds;
        distanceMeters?: number;
        durationMillis?: number;
        path?: google.maps.LatLng[];
      }>}>;
    })
      .computeRoutes(request)
      .then(({routes}) => {
        if (cancelled || !routes || routes.length === 0) return;
        const primaryRoute = routes[0];
        const created = primaryRoute.createPolylines();
        created.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#0D7377',
            strokeWeight: 6,
            strokeOpacity: 0.96,
            zIndex: 10,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = created;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, {top: 48, right: 48, bottom: 48, left: 48});
        }

        const pathCoords: google.maps.LatLngLiteral[] = [];
        created.forEach((p) => {
          const path = p.getPath();
          for (let i = 0; i < path.getLength(); i += 1) {
            const pt = path.getAt(i);
            pathCoords.push({lat: pt.lat(), lng: pt.lng()});
          }
        });

        const distanceMiles = ((primaryRoute.distanceMeters ?? 0) / 1609.344);
        const durationMinutes = Math.max(1, Math.round((primaryRoute.durationMillis ?? 0) / 60000));
        onRouteReady({
          distanceMiles,
          durationMinutes,
          pathCoords,
        });
      })
      .catch((err) => {
        const msg = String(err?.message || err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, onRouteReady]);

  return null;
};

const STALE_TELEMETRY_MS = 60_000;

function extractEpochMs(ts: unknown): number | null {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return ts;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (ts && typeof ts === 'object') {
    const maybeTimestamp = ts as {toMillis?: () => number; seconds?: number; nanoseconds?: number};
    if (typeof maybeTimestamp.toMillis === 'function') {
      const ms = maybeTimestamp.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybeTimestamp.seconds === 'number') {
      const nanos = typeof maybeTimestamp.nanoseconds === 'number' ? maybeTimestamp.nanoseconds : 0;
      return maybeTimestamp.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return null;
}

function isTelemetryStale(updatedAt: number, nowMs: number): boolean {
  if (!updatedAt || !Number.isFinite(updatedAt)) return true;
  return nowMs - updatedAt > STALE_TELEMETRY_MS;
}

function formatTelemetryAge(updatedAt: number, nowMs: number): string {
  if (!updatedAt || !Number.isFinite(updatedAt)) return 'unknown';
  const ageSec = Math.max(0, Math.floor((nowMs - updatedAt) / 1000));
  if (ageSec < 5) return 'just now';
  if (ageSec < 60) return `${ageSec}s ago`;
  const mins = Math.floor(ageSec / 60);
  const remSec = ageSec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s ago` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m ago`;
}

const DriverMarker: React.FC<{
  driver: DriverTelemetry;
  isActiveTripDriver: boolean;
  rideStatus?: RideStatus;
  nowMs: number;
}> = ({driver, isActiveTripDriver, rideStatus, nowMs}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  const isStale = isTelemetryStale(driver.updatedAt, nowMs);
  const ageLabel = formatTelemetryAge(driver.updatedAt, nowMs);

  const isEnRoute = isActiveTripDriver && rideStatus === 'en_route';
  const isInProgress = isActiveTripDriver && rideStatus === 'in_progress';
  const isPulsingActive = !isStale && (isEnRoute || isInProgress);
  const pulseColorClass = isEnRoute ? 'bg-[#C25E28]/35' : 'bg-[#0D7377]/35';

  const markerStyleClass = isStale
    ? 'bg-zinc-500/90 text-zinc-100 border-dashed border-amber-300 opacity-80'
    : isEnRoute
      ? 'bg-[#C25E28] text-white border-white scale-110'
      : isActiveTripDriver
        ? 'bg-[#0D7377] text-white border-white scale-110'
        : 'bg-zinc-900 text-white border-white';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{lat: driver.lat, lng: driver.lng}}
        onClick={() => setOpen(true)}
        title={`${driver.driverName} (${isStale ? 'Connection stale / inactive' : 'Online'})`}
        zIndex={isStale ? 13 : 15}
      >
        <div className="relative flex items-center justify-center">
          {isPulsingActive && (
            <>
              <span
                aria-hidden="true"
                className={`absolute w-11 h-11 rounded-full ${pulseColorClass} animate-driver-pulse pointer-events-none`}
              />
              <span
                aria-hidden="true"
                className={`absolute w-10 h-10 rounded-full ${pulseColorClass} opacity-40 pointer-events-none`}
              />
            </>
          )}
          <div
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center shadow-md border-2 transition-all duration-300 ${markerStyleClass}`}
          >
            <Bus className="w-4 h-4" />
            {isStale ? (
              <span
                aria-label="Potential connection loss or inactive"
                title={`Signal stale · Last update ${ageLabel}`}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-500 ring-2 ring-white flex items-center justify-center shadow-sm"
              >
                <WifiOff className="w-2.5 h-2.5 text-white" />
              </span>
            ) : (
              <span
                aria-label="Driver online"
                title={`Online · Updated ${ageLabel}`}
                className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white shadow-[0_0_6px_rgba(16,185,129,0.75)]"
              />
            )}
          </div>
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)}>
          <div className="p-1 text-xs text-zinc-800 space-y-1 min-w-[175px]">
            <div className="font-semibold text-zinc-900">{driver.driverName}</div>
            <div
              className={`inline-flex items-center gap-1.5 font-medium ${
                isStale ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {isStale ? (
                <>
                  <WifiOff className="w-3 h-3 shrink-0" />
                  <span>Signal stale · {ageLabel}</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span>Online · {ageLabel}</span>
                </>
              )}
            </div>
            {isStale && (
              <div className="text-[11px] text-zinc-500">
                No telemetry in &gt;60s (connection loss or inactive)
              </div>
            )}
            {isActiveTripDriver && rideStatus && (
              <div
                className={`font-medium capitalize ${
                  isEnRoute ? 'text-[#C25E28]' : 'text-[#0D7377]'
                }`}
              >
                {rideStatus === 'en_route'
                  ? 'En Route to Pickup'
                  : rideStatus === 'in_progress'
                    ? 'Trip In Progress'
                    : rideStatus.replace('_', ' ')}
              </div>
            )}
            <div className="font-mono tabular-nums text-zinc-600">
              {driver.lat.toFixed(4)}, {driver.lng.toFixed(4)}
            </div>
            <div className="text-zinc-600">
              {isStale
                ? 'Last known location'
                : driver.speedMph > 0
                  ? `${Math.round(driver.speedMph)} mph`
                  : 'Standing by'}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const LiveTrackingMap: React.FC<LiveTrackingMapProps> = ({
  pickup,
  dropoff,
  activeRide,
  liveDrivers,
  onRouteComputed,
  hasMapsApiKey,
}) => {
  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics | null>(null);
  const [pickupRef, pickupMarker] = useAdvancedMarkerRef();
  const [dropoffRef, dropoffMarker] = useAdvancedMarkerRef();
  const [selectedPin, setSelectedPin] = useState<'pickup' | 'dropoff' | null>(null);
  const [showTransitLayer, setShowTransitLayer] = useState(true);
  const [corridorStats, setCorridorStats] = useState<Record<string, CorridorStats>>({});
  const [focusCorridorId, setFocusCorridorId] = useState<
    'veguita_belen' | 'belen_abq' | 'all' | null
  >(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const handleRouteReady = useCallback(
    (metrics: RouteMetrics) => {
      setRouteMetrics(metrics);
      onRouteComputed?.({
        distanceMiles: metrics.distanceMiles,
        durationMinutes: metrics.durationMinutes,
      });
    },
    [onRouteComputed]
  );

  const handleCorridorStats = useCallback((stats: Record<string, CorridorStats>) => {
    setCorridorStats((prev) => ({...prev, ...stats}));
  }, []);

  const handleFocusHandled = useCallback(() => {
    setFocusCorridorId(null);
  }, []);

  // If the ride has live driver coords stored on it, include that marker cleanly
  const displayedDrivers: DriverTelemetry[] = [...liveDrivers];
  if (
    activeRide &&
    typeof activeRide.driverLat === 'number' &&
    typeof activeRide.driverLng === 'number' &&
    activeRide.driverId &&
    !displayedDrivers.some((d) => d.driverId === activeRide.driverId)
  ) {
    const rideUpdatedMs = extractEpochMs(activeRide.updatedAt) ?? 0;
    displayedDrivers.push({
      driverId: activeRide.driverId,
      driverName: activeRide.driverName || 'Assigned Rio Shuttle',
      lat: activeRide.driverLat,
      lng: activeRide.driverLng,
      heading: 0,
      speedMph: activeRide.status === 'in_progress' || activeRide.status === 'en_route' ? 42 : 0,
      rideId: activeRide.rideId,
      updatedAt: rideUpdatedMs,
    });
  }

  const onlineDriverCount = displayedDrivers.filter((d) => !isTelemetryStale(d.updatedAt, nowMs)).length;
  const staleDriverCount = displayedDrivers.length - onlineDriverCount;

  return (
    <div className="bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-[#E5E0D8] flex flex-wrap items-center justify-between gap-3 bg-[#FAF9F6]">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-zinc-900">
          <Compass className="w-4 h-4 text-[#0D7377]" />
          <span>Veguita &amp; Rio Grande Estates Live GPS</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600 font-mono tabular-nums">
          <button
            type="button"
            onClick={() => setShowTransitLayer((v) => !v)}
            aria-pressed={showTransitLayer}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-sans text-xs font-medium transition-colors ${
              showTransitLayer
                ? 'bg-[#0D7377] text-white border-[#0D7377]'
                : 'bg-white text-zinc-700 border-[#E5E0D8] hover:bg-[#F3F1EC]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Rio Rides Transit Layer</span>
          </button>

          {routeMetrics ? (
            <>
              <span className="inline-flex items-center gap-1">
                <RouteIcon className="w-3.5 h-3.5 text-[#0D7377]" />
                {routeMetrics.distanceMiles.toFixed(1)} mi
              </span>
              <span aria-hidden="true">·</span>
              <span>{routeMetrics.durationMinutes} min drive</span>
            </>
          ) : (
            <span>34.4848° N, 106.7623° W</span>
          )}
        </div>
      </div>

      <div className="relative w-full h-[360px] lg:h-[480px] bg-[#F3F1EC]">
        {hasMapsApiKey ? (
          <>
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={VEGUITA_CENTER}
              defaultZoom={11}
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{width: '100%', height: '100%'}}
            >
              <RioRidesTransitLayer
                visible={showTransitLayer}
                focusCorridorId={focusCorridorId}
                onCorridorStats={handleCorridorStats}
                onFocusHandled={handleFocusHandled}
              />

              <RoutePolylineLayer
                pickup={pickup}
                dropoff={dropoff}
                onRouteReady={handleRouteReady}
              />

              {showTransitLayer &&
                TRANSIT_HUB_STOPS.map((stop) => (
                  <TransitHubMarker key={stop.id} stop={stop} />
                ))}

              <AdvancedMarker
                ref={pickupRef}
                position={{lat: pickup.lat, lng: pickup.lng}}
                onClick={() => setSelectedPin('pickup')}
                title="Pickup Location"
                zIndex={12}
              >
                <Pin background="#0D7377" borderColor="#09595C" glyphColor="#FAF9F6" scale={1.15}>
                  P
                </Pin>
              </AdvancedMarker>

              <AdvancedMarker
                ref={dropoffRef}
                position={{lat: dropoff.lat, lng: dropoff.lng}}
                onClick={() => setSelectedPin('dropoff')}
                title="Dropoff Destination"
                zIndex={12}
              >
                <Pin background="#C25E28" borderColor="#9A481C" glyphColor="#FAF9F6" scale={1.15}>
                  D
                </Pin>
              </AdvancedMarker>

              {selectedPin === 'pickup' && pickupMarker && (
                <InfoWindow anchor={pickupMarker} onCloseClick={() => setSelectedPin(null)}>
                  <div className="p-1 text-xs">
                    <div className="font-semibold text-zinc-900">Pickup</div>
                    <div className="text-zinc-600 max-w-[200px]">{pickup.address}</div>
                  </div>
                </InfoWindow>
              )}

              {selectedPin === 'dropoff' && dropoffMarker && (
                <InfoWindow anchor={dropoffMarker} onCloseClick={() => setSelectedPin(null)}>
                  <div className="p-1 text-xs">
                    <div className="font-semibold text-zinc-900">Destination</div>
                    <div className="text-zinc-600 max-w-[200px]">{dropoff.address}</div>
                  </div>
                </InfoWindow>
              )}

              {displayedDrivers.map((driver) => {
                const isActiveTripDriver = activeRide?.driverId === driver.driverId;
                return (
                  <DriverMarker
                    key={driver.driverId}
                    driver={driver}
                    isActiveTripDriver={isActiveTripDriver}
                    rideStatus={isActiveTripDriver ? activeRide?.status : undefined}
                    nowMs={nowMs}
                  />
                );
              })}
            </GoogleMap>

            {/* Custom Rio Rides Transit Layer Legend Overlay */}
            {showTransitLayer && (
              <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur-sm border border-[#E5E0D8] rounded-xl p-3 shadow-md max-w-[255px] space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E5E0D8]">
                  <span className="font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5 text-[#0D7377]" />
                    <span>Rio Rides Transit Network</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFocusCorridorId('all')}
                    className="text-[11px] font-medium text-[#0D7377] hover:underline shrink-0"
                  >
                    Fit All
                  </button>
                </div>

                <div className="space-y-1.5">
                  {TRANSIT_CORRIDORS.map((corridor) => {
                    const stats = corridorStats[corridor.id];
                    return (
                      <button
                        key={corridor.id}
                        type="button"
                        onClick={() => setFocusCorridorId(corridor.id)}
                        className="w-full text-left flex items-start gap-2 rounded-lg p-1 -mx-1 hover:bg-[#FAF9F6] transition-colors"
                      >
                        <span
                          className="w-3.5 h-1.5 rounded-sm mt-1.5 shrink-0"
                          style={{backgroundColor: corridor.color}}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-zinc-900 truncate">
                            {corridor.label}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                            {corridor.fareLabel}
                            {stats
                              ? ` · ${stats.distanceMiles.toFixed(1)} mi (${stats.durationMinutes}m)`
                              : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-2 pt-1 border-t border-[#E5E0D8] text-[11px] text-zinc-600">
                    <span className="w-3.5 h-1.5 rounded-sm bg-[#0D7377] shrink-0" />
                    <span>Selected Trip Route</span>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#F3F1EC]">
            <Navigation className="w-8 h-8 text-[#0D7377] mb-3" />
            <p className="text-sm font-semibold text-zinc-900">
              Loading Google Maps GPS Corridor
            </p>
            <p className="mt-1 text-xs text-zinc-600 max-w-sm">
              Veguita / Rio Grande Estates ({pickup.lat.toFixed(4)}, {pickup.lng.toFixed(4)}) to{' '}
              {dropoff.address}
            </p>
          </div>
        )}
      </div>

      <div className="px-4 py-2.5 bg-white border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
        <div className="flex items-center gap-4">
          <span>
            <strong className="text-[#0D7377]">P</strong> {pickup.address.split(',')[0]}
          </span>
          <span aria-hidden="true">→</span>
          <span>
            <strong className="text-[#C25E28]">D</strong> {dropoff.address.split(',')[0]}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          {displayedDrivers.length === 0 ? (
            <span>0 live shuttles tracking</span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {onlineDriverCount} online
              </span>
              {staleDriverCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-amber-700">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  {staleDriverCount} stale (&gt;60s)
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
