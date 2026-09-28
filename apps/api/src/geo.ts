import type { GeofenceVerificationResult, OfficeLocation } from '@upasthiq/contracts';

/**
 * Haversine formula for spherical distance on Earth.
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

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 10) / 10;
}

export function isInsideGeofence(
  userLat: number,
  userLon: number,
  targetLat: number,
  targetLon: number,
  radiusMeters: number
): boolean {
  if (
    !Number.isFinite(userLat) ||
    !Number.isFinite(userLon) ||
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLon) ||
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
  if (
    !Number.isFinite(userLat) ||
    !Number.isFinite(userLon) ||
    userLat < -90 ||
    userLat > 90 ||
    userLon < -180 ||
    userLon > 180
  ) {
    return { result: 'LOCATION_UNAVAILABLE', distanceMeters: 0 };
  }

  if (!locations.length) {
    return { result: 'VERIFIED_INSIDE', distanceMeters: 0 };
  }

  if (accuracyMeters !== undefined && accuracyMeters > maxAccuracyMeters) {
    return { result: 'LOW_ACCURACY', distanceMeters: 0 };
  }

  let matchedOffice: OfficeLocation | undefined;
  let minDistance = Infinity;

  for (const office of locations) {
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
