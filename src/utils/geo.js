const crypto = require('node:crypto');

const EARTH_RADIUS_KM = 6371;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function isValidCoord(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Haversine distance in kilometers.
 */
function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Bounding box for fast indexed SQL pre-filtering before exact Haversine check.
 */
function boundingBox(lat, lng, radiusKm) {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.max(0.01, Math.cos(toRad(lat)));
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

/**
 * Deliberately fuzzes donor/user coordinates by ~350-750m so an exact home address
 * is never stored or exposed on the map (FR-2.5).
 */
function fuzzLocation(lat, lng) {
  const angle = (crypto.randomInt(0, 360) * Math.PI) / 180;
  const distKm = 0.35 + (crypto.randomInt(0, 400) / 1000);
  const dLat = (distKm * Math.cos(angle)) / 111.32;
  const dLng = (distKm * Math.sin(angle)) / (111.32 * Math.max(0.1, Math.cos(toRad(lat))));
  return {
    lat: Number((lat + dLat).toFixed(4)),
    lng: Number((lng + dLng).toFixed(4)),
  };
}

module.exports = {
  isValidCoord,
  haversineKm,
  boundingBox,
  fuzzLocation,
};
