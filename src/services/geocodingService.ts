import {
  findColombianMunicipality, getBarrioCoordinates, normalizeNeighborhood,
} from '../data/colombiaTerritoryData';
import { parseColombianAddress } from '../utils/addressParser';
import type { BarrioCatalogEntry, CascadeGeocodeResult, GeocodeCandidate, StructuredAddressInput } from './geocodingTypes';

const catalogs = new Map<string, Promise<BarrioCatalogEntry[]>>();

export function loadBarriosCatalog(municipio: string, departamento: string): Promise<BarrioCatalogEntry[]> {
  const code = findColombianMunicipality(municipio, departamento)?.dane_code;
  if (!code) return Promise.resolve([]);
  const cached = catalogs.get(code);
  if (cached) return cached;

  const request = fetch('/api/v1/geosearch/barrios?codigo=' + encodeURIComponent(code), {
    signal: AbortSignal.timeout(16000),
  }).then(async (response) => {
    if (!response.ok) throw new Error('Catálogo de barrios no disponible.');
    const data = await response.json();
    if (data.codigo !== code || !Array.isArray(data.barrios)) throw new Error('Catálogo de otro municipio.');
    return data.barrios as BarrioCatalogEntry[];
  }).catch(() => {
    catalogs.delete(code);
    return [];
  });
  catalogs.set(code, request);
  return request;
}

export async function getBarrioContext(barrio: string, municipio: string, departamento: string) {
  const name = normalizeNeighborhood(barrio);
  if (!name) return null;
  const local = getBarrioCoordinates(barrio, municipio, departamento);
  if (local) return local;
  const entries = await loadBarriosCatalog(municipio, departamento);
  const matches = entries.filter((entry) => normalizeNeighborhood(entry.name) === name);
  if (!matches.length) return null;
  const { lat, lng } = matches[0];
  if (matches.some((entry) => haversineDistanceKm(lat, lng, entry.lat, entry.lng) > 0.5)) return null;
  return { lat, lng };
}

export function buildNormalizedAddress(input: StructuredAddressInput): string {
  const entered = (input.direccionTexto || input.numeroVia || '').split(',')[0].trim();
  if (!entered) return '';
  const type = (input.tipoVia || 'Calle').trim();
  const parsed = parseColombianAddress(entered);
  const withType = parsed.tipo_via ? entered : type + ' ' + entered;
  if (input.direccionTexto || parsed.tipo_via || /[#-]|\d\s+\d/.test(entered)) {
    return parseColombianAddress(withType).eje_geocodificacion;
  }
  const main = [type, entered, input.letraVia?.toUpperCase(), input.bis ? 'Bis' : '', input.cuadranteVia]
    .filter(Boolean).join(' ');
  const cross = [input.numeroCruce, input.letraCruce?.toUpperCase(), input.cuadranteCruce].filter(Boolean).join(' ');
  return cross ? main + ' # ' + cross + (input.numeroPredio ? ' - ' + input.numeroPredio : '') : main;
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * radians / 2) ** 2 +
    Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin((lon2 - lon1) * radians / 2) ** 2;
  return Number((12742 * Math.asin(Math.sqrt(Math.min(a, 1)))).toFixed(3));
}

export function scoreCandidate(
  candidate: GeocodeCandidate,
  input: StructuredAddressInput,
  neighborhood?: { lat: number; lng: number } | null,
  gps?: { lat: number; lng: number; accuracy?: number } | null,
) {
  let score = candidate.locationType === 'ROOFTOP' ? 100 :
    candidate.locationType === 'RANGE_INTERPOLATED' ? 75 : 55;
  const wanted = normalizeNeighborhood(input.barrio);
  const returned = normalizeNeighborhood(candidate.matchedComponents.neighborhood || '');
  if (wanted && wanted === returned) score += 35;
  if (/\bsur\b/i.test(buildNormalizedAddress(input)) && /\bnorte\b/i.test(candidate.address)) {
    score -= 50;
    candidate.warnings.push('La dirección especifica Sur pero el punto apunta al Norte.');
  }
  if (neighborhood) {
    const distance = haversineDistanceKm(candidate.lat, candidate.lng, neighborhood.lat, neighborhood.lng);
    candidate.distanceToBarrioKm = distance;
    score += distance <= 0.6 ? 30 : distance <= 1.5 ? 15 : 0;
    if (distance > 2.5 && wanted !== returned) {
      score -= 55;
      candidate.warnings.push('El punto está alejado del barrio indicado.');
    }
  }
  // La posición del operador es una señal débil: la dirección puede pertenecer a otra persona.
  if (gps && (gps.accuracy ?? Infinity) <= 35) {
    const distance = haversineDistanceKm(candidate.lat, candidate.lng, gps.lat, gps.lng);
    candidate.distanceToGpsMeters = Math.round(distance * 1000);
    if (distance <= 0.15) score += 5;
  }
  candidate.score = score;
  return score;
}

async function lookupAddress(address: string, input: StructuredAddressInput, token?: string, signal?: AbortSignal) {
  if (!address) return [];
  const timeout = AbortSignal.timeout(13000);
  try {
    const response = await fetch('/api/v1/geosearch/address', {
      method: 'POST',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Token ' + token } : {}) },
      body: JSON.stringify({ address, barrio: input.barrio.trim(), departamento: input.departamento, municipio: input.municipio }),
    });
    if (!response.ok) return [];
    const result = await response.json();
    return Array.isArray(result.candidates) ? result.candidates as GeocodeCandidate[] : [];
  } catch {
    return [];
  }
}

export async function geocodeCascade(
  input: StructuredAddressInput,
  gps?: { lat: number; lng: number; accuracy?: number } | null,
  options: { token?: string; signal?: AbortSignal } = {},
): Promise<CascadeGeocodeResult> {
  const town = findColombianMunicipality(input.municipio, input.departamento);
  if (!town) throw new Error('Selecciona un municipio válido dentro del departamento.');
  const address = buildNormalizedAddress(input);
  const [rawCandidates, barrioCenter] = await Promise.all([
    lookupAddress(address, input, options.token, options.signal),
    getBarrioContext(input.barrio, input.municipio, input.departamento),
  ]);
  options.signal?.throwIfAborted();
  const ranked = rawCandidates.map((candidate) => {
    scoreCandidate(candidate, input, barrioCenter, gps);
    return candidate;
  }).sort((a, b) => b.score - a.score);
  const candidates: GeocodeCandidate[] = [];
  for (const candidate of ranked) {
    if (candidate.warnings.some((warning) => /apunta al Norte|alejado del barrio/.test(warning))) continue;
    if (!candidates.some((other) => haversineDistanceKm(other.lat, other.lng, candidate.lat, candidate.lng) < 0.015)) {
      candidates.push(candidate);
    }
  }

  if (candidates.length === 0) {
    const label = barrioCenter
      ? 'Referencia de barrio: ' + input.barrio.trim() + ', ' + town.nombre
      : 'Referencia municipal: ' + town.display_name;
    candidates.push({
      id: barrioCenter ? 'barrio-center' : 'municipio-center',
      label, address,
      lat: barrioCenter?.lat ?? town.lat, lng: barrioCenter?.lng ?? town.lon,
      precision: barrioCenter ? 'APROXIMADA' : 'SOLO_MUNICIPIO',
      locationType: barrioCenter ? 'GEOMETRIC_CENTER' : 'APPROXIMATE', score: 0,
      warnings: ['Ajusta o confirma el pin antes de guardar.'],
      reasons: [label], matchedComponents: { locality: town.nombre },
      step: barrioCenter ? 'e_barrio_centro' : 'f_municipio',
    });
  }

  const [selected, second] = candidates;
  const hasTieConflict = Boolean(second && selected.score - second.score <= 15 &&
    haversineDistanceKm(selected.lat, selected.lng, second.lat, second.lng) > 0.15);
  const explanation = hasTieConflict ? 'Hay varias coincidencias. Elige la correcta en el mapa.' :
    selected.precision === 'EXACTA' ? 'Se encontró la placa de esta dirección.' :
    selected.precision === 'SOLO_MUNICIPIO' ? 'Solo se ubicó el municipio. Marca el punto de la vivienda o usa el GPS.' :
    'Ubicación de referencia. Revisa el punto antes de guardar.';
  return {
    selected, candidates, hasTieConflict, tieCandidates: hasTieConflict ? [selected, second] : undefined,
    barrioCenter: barrioCenter || undefined, normalizedAddressString: address, explanation,
  };
}

