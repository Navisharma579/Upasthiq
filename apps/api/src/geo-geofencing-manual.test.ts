import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { calculateDistanceMeters, evaluateGeofence, formatDistance, isInsideGeofence, isValidCoordinate } from './geo.js';
import { hashPassword } from './security.js';
import { emptyState, Store } from './store.js';
import type { OfficeLocation } from '@upasthiq/contracts';

describe('GPS Geofencing & Location Engine Practical Verification', () => {
  const officeBLR: OfficeLocation = {
    id: 'loc-blr',
    companyId: 'comp-1',
    name: 'Bengaluru Tech Park Office',
    address: 'Outer Ring Road, Bengaluru',
    latitude: 12.9279,
    longitude: 77.6833,
    radiusMeters: 200,
    active: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const officeJPR: OfficeLocation = {
    id: 'loc-jpr',
    companyId: 'comp-1',
    name: 'Jaipur SEZ Office',
    address: 'Mahapura, SEZ, Jaipur',
    latitude: 26.8524,
    longitude: 75.7681,
    radiusMeters: 300,
    active: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const officeInactive: OfficeLocation = {
    id: 'loc-closed',
    companyId: 'comp-1',
    name: 'Old Closed Office',
    address: 'Old Town',
    latitude: 12.9300,
    longitude: 77.6850,
    radiusMeters: 500,
    active: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  it('1. Haversine Distance & Precision Math', () => {
    // Distance to same point must be 0
    expect(calculateDistanceMeters(12.9279, 77.6833, 12.9279, 77.6833)).toBe(0);

    // Distance between BLR office and a point ~100m away (lat 12.9288, lon 77.6833)
    const dist100m = calculateDistanceMeters(12.9279, 77.6833, 12.9288, 77.6833);
    expect(dist100m).toBeGreaterThan(90);
    expect(dist100m).toBeLessThan(110);

    // Distance between BLR office (12.9279, 77.6833) and JPR office (26.8524, 75.7681) ~1560km
    const distIntercity = calculateDistanceMeters(12.9279, 77.6833, 26.8524, 75.7681);
    expect(distIntercity).toBeGreaterThan(1_500_000);
    expect(distIntercity).toBeLessThan(1_700_000);

    // Distance Formatter
    expect(formatDistance(45)).toBe('45m');
    expect(formatDistance(950)).toBe('950m');
    expect(formatDistance(2450)).toBe('2.5 km');
  });

  it('2. Coordinate Validation & Edge Boundary Checks', () => {
    expect(isValidCoordinate(12.9279, 77.6833)).toBe(true);
    expect(isValidCoordinate(0, 0)).toBe(true);
    expect(isValidCoordinate(-90, 180)).toBe(true);
    expect(isValidCoordinate(90, -180)).toBe(true);

    // Out of bounds or invalid
    expect(isValidCoordinate(91, 77.6833)).toBe(false);
    expect(isValidCoordinate(-90.1, 77.6833)).toBe(false);
    expect(isValidCoordinate(12.9279, 180.5)).toBe(false);
    expect(isValidCoordinate(NaN, 77.6833)).toBe(false);
    expect(isValidCoordinate(12.9279, Infinity)).toBe(false);

    // isInsideGeofence validation
    expect(isInsideGeofence(12.9279, 77.6833, 12.9279, 77.6833, 200)).toBe(true);
    expect(isInsideGeofence(91, 77.6833, 12.9279, 77.6833, 200)).toBe(false);
    expect(isInsideGeofence(12.9279, 77.6833, 12.9279, 77.6833, -10)).toBe(false);
  });

  it('3. Geofence Evaluation Engine (Multi-Office & Accuracy Filters)', () => {
    const locations = [officeBLR, officeJPR, officeInactive];

    // Case 3a: Point inside BLR office radius (dist ~50m)
    const resBLR = evaluateGeofence(12.9283, 77.6833, 15, locations, 100);
    expect(resBLR.result).toBe('VERIFIED_INSIDE');
    expect(resBLR.matchedOffice?.id).toBe('loc-blr');
    expect(resBLR.distanceMeters).toBeLessThanOrEqual(200);

    // Case 3b: Point inside JPR office radius
    const resJPR = evaluateGeofence(26.8530, 75.7681, 10, locations, 100);
    expect(resJPR.result).toBe('VERIFIED_INSIDE');
    expect(resJPR.matchedOffice?.id).toBe('loc-jpr');

    // Case 3c: Point outside all active offices
    const resFar = evaluateGeofence(13.0000, 77.7000, 20, locations, 100);
    expect(resFar.result).toBe('VERIFIED_OUTSIDE');
    expect(resFar.matchedOffice).toBeUndefined();
    expect(resFar.distanceMeters).toBeGreaterThan(5000);

    // Case 3d: Low GPS Accuracy Threshold Check (> maxAccuracyMeters)
    const resLowAcc = evaluateGeofence(12.9283, 77.6833, 150, locations, 100);
    expect(resLowAcc.result).toBe('LOW_ACCURACY');

    // Case 3e: Inactive Office Filtering (Point inside inactive office coords shouldn't match inactive office)
    const resInactivePoint = evaluateGeofence(12.9300, 77.6850, 10, [officeInactive], 100);
    // Since inactive office is filtered out, activeLocations becomes empty -> returns VERIFIED_INSIDE with 0m
    expect(resInactivePoint.result).toBe('VERIFIED_INSIDE');

    // Case 3f: Invalid Coordinates input
    const resInvalid = evaluateGeofence(99, 999, 10, locations, 100);
    expect(resInvalid.result).toBe('LOCATION_UNAVAILABLE');
  });

  it('4. API Integration: Geofenced Attendance Punch In & Out', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({ store, demoMode: true });

    const pwdHash = await hashPassword('EmpPass#123456');

    await store.transaction(async state => {
      state.companies.push({ id: 'comp-1', name: 'Geo Test Corp', timezone: 'Asia/Kolkata', currency: 'INR', active: true });
      state.users.push({ id: 'user-emp-1', name: 'John Doe', email: 'john@geotest.com', passwordHash: pwdHash, active: true });
      state.employees.push({
        id: 'emp-1', companyId: 'comp-1', employeeCode: 'GEO001', firstName: 'John', lastName: 'Doe', email: 'john@geotest.com',
        department: 'Field Ops', designation: 'Engineer', employmentType: 'full_time', joinedOn: '2026-01-01', status: 'active', office: 'Bengaluru Tech Park Office',
        version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
      });
      state.memberships.push({ id: 'mem-1', companyId: 'comp-1', userId: 'user-emp-1', employeeId: 'emp-1', role: 'employee', active: true });

      // Add Active Office Location
      state.locations.push(officeBLR);

      // Add Attendance Policy with Geofence Enforced
      state.attendancePolicies.push({
        id: 'policy-1', companyId: 'comp-1', name: 'Strict Geofence Policy',
        allowedModes: ['office', 'remote', 'field'], geofenceEnforced: true, selfieRequired: false, overtimeEnabled: true, cutoffDay: 25,
        maxAccuracyMeters: 100, version: 1, active: true
      });
    });

    // Login as Employee
    const loginRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'john@geotest.com', password: 'EmpPass#123456', client: 'web' }
    });
    const cookieHeader = `upasthiq_session=${loginRes.cookies.find(c => c.name === 'upasthiq_session')!.value}`;
    const csrfToken = loginRes.json().csrfToken;

    // 4a. Punch In Outside Geofence (Should be REJECTED with 403 OUTSIDE_GEOFENCE)
    const punchOutside = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: {
        workMode: 'office',
        location: { latitude: 13.0000, longitude: 77.7000, accuracyMeters: 15 },
        client: 'web'
      }
    });
    expect(punchOutside.statusCode).toBe(403);
    expect(punchOutside.json().code).toBe('OUTSIDE_GEOFENCE');

    // 4b. Punch In with Low Accuracy (Should be REJECTED with 400 LOW_GPS_ACCURACY)
    const punchLowAcc = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: {
        workMode: 'office',
        location: { latitude: 12.9279, longitude: 77.6833, accuracyMeters: 350 }, // > 250m web limit
        client: 'web'
      }
    });
    expect(punchLowAcc.statusCode).toBe(400);
    expect(punchLowAcc.json().code).toBe('LOW_GPS_ACCURACY');

    // 4c. Punch In Inside Geofence (Should SUCCEED HTTP 201)
    const punchInside = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: {
        workMode: 'office',
        location: { latitude: 12.9280, longitude: 77.6833, accuracyMeters: 12 },
        client: 'web'
      }
    });
    expect(punchInside.statusCode).toBe(201);
    const punchInBody = punchInside.json();
    expect(punchInBody.punch.location.insideGeofence).toBe(true);
    expect(punchInBody.punch.location.verificationResult).toBe('VERIFIED_INSIDE');
    expect(punchInBody.punch.location.officeLocationId).toBe('loc-blr');

    // 4d. Punch Out Inside Geofence
    const punchOutRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-out',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: {
        workMode: 'office',
        location: { latitude: 12.9280, longitude: 77.6833, accuracyMeters: 10 },
        client: 'web'
      }
    });
    expect(punchOutRes.statusCode).toBe(201);
    expect(punchOutRes.json().punch.location.verificationResult).toBe('VERIFIED_INSIDE');

    // 4e. Remote Work Mode Punch (Bypasses geofence requirement)
    const punchRemote = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: {
        workMode: 'remote',
        location: { latitude: 20.0000, longitude: 78.0000, accuracyMeters: 20 },
        client: 'web'
      }
    });
    expect(punchRemote.statusCode).toBe(201);
    expect(punchRemote.json().punch.location.verificationResult).toBe('REMOTE_APPROVED');
  });
});
