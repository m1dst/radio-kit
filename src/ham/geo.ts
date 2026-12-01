/**
 * Maidenhead locator centres and great-circle distances (new in radio-kit; used by Worked All
 * distance scoring). Pure, deterministic arithmetic.
 */
import { parseLocator } from './locator.js';

export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_KM = 6371;
const EXT_RE = /^[A-R]{2}[0-9]{2}[A-X]{2}([0-9]{2})$/;

/** Centre of the 4-, 6- or 8-character square named by `locator`, or null if invalid. */
export function locatorCentre(locator: string | undefined | null): LatLon | null {
  const p = parseLocator(locator);
  if (!p) return null;
  let lon = p.lon;
  let lat = p.lat;
  let w = 2; // width of the current square in degrees of longitude
  let h = 1; // height in degrees of latitude
  if (p.full.length >= 6) {
    w = 2 / 24;
    h = 1 / 24;
    lon += (p.full.charCodeAt(4) - 65) * w;
    lat += (p.full.charCodeAt(5) - 65) * h;
    const ext = EXT_RE.exec(p.full);
    if (ext) {
      w /= 10;
      h /= 10;
      lon += Number(ext[1]![0]) * w;
      lat += Number(ext[1]![1]) * h;
    }
  }
  return { lat: lat + h / 2, lon: lon + w / 2 };
}

function toPoint(v: string | LatLon): LatLon | null {
  return typeof v === 'string' ? locatorCentre(v) : v;
}

/** Great-circle distance in km (mean Earth radius) between two locators or positions; null if either is invalid. */
export function distanceKm(a: string | LatLon, b: string | LatLon): number | null {
  const p = toPoint(a);
  const q = toPoint(b);
  if (!p || !q) return null;
  const rad = Math.PI / 180;
  const dLat = (q.lat - p.lat) * rad;
  const dLon = (q.lon - p.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}
