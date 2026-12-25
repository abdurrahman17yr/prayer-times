/* District list, the saved choice and GPS detection. Coordinates never leave the browser. */
const STORAGE_KEY = "waqt:district";
const MAX_DISTANCE_KM = 80; // farther than this from every district town means "outside"

export async function loadDistricts() {
  const response = await fetch("assets/districts.json");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function savedChoice() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** manual = true when the person picked it, so GPS will not override it later. */
export function saveChoice(id, manual) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id, manual }));
  } catch {
    /* the choice lasts for this visit only */
  }
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export function nearestDistrict(districts, lat, lon) {
  let best = null;
  for (const district of districts) {
    const km = distanceKm(lat, lon, district.lat, district.lon);
    if (!best || km < best.km) best = { district, km };
  }
  return best;
}

export async function permissionState() {
  try {
    return (await navigator.permissions.query({ name: "geolocation" })).state;
  } catch {
    return "unknown";
  }
}

function position() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 12_000,
      maximumAge: 600_000,
    });
  });
}

/** Resolves to { district } or { problem: "geoDenied" | "geoOutside" | ... } (i18n keys). */
export async function detectDistrict(districts) {
  if (!navigator.geolocation) return { problem: "geoUnsupported" };
  try {
    const { coords } = await position();
    const { latitude: lat, longitude: lon } = coords;
    const inBounds = lat >= 20.5 && lat <= 26.75 && lon >= 88 && lon <= 92.75;
    const nearest = nearestDistrict(districts, lat, lon);
    if (!inBounds || nearest.km > MAX_DISTANCE_KM) return { problem: "geoOutside" };
    return { district: nearest.district };
  } catch (error) {
    return { problem: error.code === 1 ? "geoDenied" : "geoUnavailable" };
  }
}
