import type { GeofenceVerificationResult, OfficeLocation } from '@upasthiq/contracts';

/**
 * Haversine formula for spherical distance on Earth.
 * Includes numerical clamping for floating point stability at extreme points.
 * Returns distance in meters.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const EARTH_RADIUS_METERS = 6371000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  // Clamp a to [0, 1] to prevent NaN from floating point overflow
  const clampedA = Math.max(0, Math.min(1, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return Math.round(EARTH_RADIUS_METERS * c * 10) / 10;
}

export function isValidCoordinate(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function isInsideGeofence(
  userLat: number,
  userLon: number,
  targetLat: number,
  targetLon: number,
  radiusMeters: number
): boolean {
  if (
    !isValidCoordinate(userLat, userLon) ||
    !isValidCoordinate(targetLat, targetLon) ||
    !Number.isFinite(radiusMeters) ||
    radiusMeters <= 0
  ) {
    return false;
  }
  const distance = calculateDistanceMeters(userLat, userLon, targetLat, targetLon);
  return distance <= radiusMeters;
}

export interface GeofenceEvaluation {
  result: GeofenceVerificationResult;
  distanceMeters: number;
  matchedOffice?: OfficeLocation;
}

export function evaluateGeofence(
  userLat: number,
  userLon: number,
  accuracyMeters: number | undefined,
  locations: OfficeLocation[],
  maxAccuracyMeters = 100
): GeofenceEvaluation {
  if (!isValidCoordinate(userLat, userLon)) {
    return { result: 'LOCATION_UNAVAILABLE', distanceMeters: 0 };
  }

  const activeLocations = locations.filter(loc => loc.active !== false);

  if (!activeLocations.length) {
    return { result: 'VERIFIED_INSIDE', distanceMeters: 0 };
  }

  if (accuracyMeters !== undefined && (accuracyMeters < 0 || accuracyMeters > maxAccuracyMeters)) {
    return { result: 'LOW_ACCURACY', distanceMeters: 0 };
  }

  let matchedOffice: OfficeLocation | undefined;
  let minDistance = Infinity;

  for (const office of activeLocations) {
    const dist = calculateDistanceMeters(userLat, userLon, office.latitude, office.longitude);
    if (dist < minDistance) {
      minDistance = dist;
    }
    if (dist <= office.radiusMeters && (!matchedOffice || dist < calculateDistanceMeters(userLat, userLon, matchedOffice.latitude, matchedOffice.longitude))) {
      matchedOffice = office;
    }
  }

  if (matchedOffice) {
    return {
      result: 'VERIFIED_INSIDE',
      distanceMeters: Math.round(calculateDistanceMeters(userLat, userLon, matchedOffice.latitude, matchedOffice.longitude)),
      matchedOffice,
    };
  }

  return {
    result: 'VERIFIED_OUTSIDE',
    distanceMeters: Math.round(minDistance),
  };
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)}m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}
