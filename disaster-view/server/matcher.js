const EARTH_RADIUS_M = 6371000;

export function haversineM(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/**
 * 재난 지점 주변 카메라 매칭.
 * @returns [{ id, name, type, distanceM }] 거리 오름차순, radiusM 이내, 최대 max개
 */
export function matchCameras(lat, lon, cameras, { radiusM = 1500, max = 9 } = {}) {
  return cameras
    .map((cam) => ({
      id: cam.id,
      name: cam.name,
      type: cam.type,
      lat: cam.lat,
      lon: cam.lon,
      distanceM: Math.round(haversineM(lat, lon, cam.lat, cam.lon)),
    }))
    .filter((c) => c.distanceM <= radiusM)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, max);
}
