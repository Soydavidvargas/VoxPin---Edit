import { normalizeMunicipalName, normalizeNeighborhood } from '../data/colombiaTerritoryData.ts';
import type { GeoSearchResult } from '../data/colombiaTerritoryData.ts';
import { formatToDianAddress, parseColombianAddress } from '../utils/addressParser.ts';
import type { BarrioCatalogEntry, GeocodeCandidate, GoogleLocationType } from '../services/geocodingTypes.ts';

const CATASTRO_BOGOTA = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/Mapa_Referencia/Mapa_Referencia/MapServer';
const OVERPASS = 'https://overpass.osm.lat/api/interpreter';
const catalogCache = new Map<string, { expires: number; request: Promise<BarrioCatalogEntry[]> }>();

function inColombia(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -4.3 && lat <= 13.5 && lng >= -81.8 && lng <= -66.8;
}

export function fetchMunicipalBarrios(code: string): Promise<BarrioCatalogEntry[]> {
  if (!/^\d{5}$/.test(code)) return Promise.resolve([]);
  const cached = catalogCache.get(code);
  if (cached && cached.expires > Date.now()) return cached.request;
  const query = `[out:json][timeout:12];
rel["boundary"="administrative"]["admin_level"~"^(4|6)$"]["divipola"="${code}"];
map_to_area -> .municipio;
(
  nwr["place"~"^(neighbourhood|suburb|quarter)$"]["name"](area.municipio);
  rel["boundary"="administrative"]["admin_level"~"^(8|9|10)$"]["name"](area.municipio);
);
out center;`;
  const url = new URL(process.env.GEO_OVERPASS_URL || OVERPASS);
  url.searchParams.set('data', query);
  const osm = fetch(url, { signal: AbortSignal.timeout(10000) }).then(async (response) => {
    if (!response.ok) throw new Error('OpenStreetMap no está disponible.');
    const data = await response.json();
    if (data.remark || !Array.isArray(data.elements)) throw new Error('Catálogo territorial incompleto.');
    const entries: BarrioCatalogEntry[] = data.elements.flatMap((feature: any) => {
      const name = feature.tags?.name?.trim();
      const { lat, lon: lng } = feature.center || feature;
      return name && inColombia(lat, lng) ? [{ name, lat, lng }] : [];
    });
    return entries;
  });
  const sources = code === '11001' ? [osm, fetchBogotaSectors()] : [osm];
  const request = Promise.allSettled(sources).then((results) => {
    if (results.every((result) => result.status === 'rejected')) throw new Error('Catálogo sin conexión.');
    const entries = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
    // Un sector y un barrio pueden compartir nombre. Los puntos lejos entre sí se conservan.
    const unique = new Map(entries.map((item) => [
      `${normalizeNeighborhood(item.name)}:${item.lat.toFixed(3)}:${item.lng.toFixed(3)}`, item,
    ]));
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, 'es-CO'));
  }).catch((error) => {
    catalogCache.delete(code);
    throw error;
  });
  catalogCache.set(code, { expires: Date.now() + 24 * 60 * 60 * 1000, request });
  return request;
}

async function fetchBogotaSectors(): Promise<BarrioCatalogEntry[]> {
  const barrios: BarrioCatalogEntry[] = [];
  const signal = AbortSignal.timeout(8500);
  for (let offset = 0; ; offset += 1000) {
    const url = new URL(CATASTRO_BOGOTA + '/37/query');
    url.search = new URLSearchParams({
      where: 'SCATIPO IN (0,2)', outFields: 'SCANOMBRE', outSR: '4326', f: 'json',
      resultOffset: String(offset), resultRecordCount: '1000', orderByFields: 'OBJECTID',
      maxAllowableOffset: '0.00005',
    }).toString();
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Sectores de Catastro no disponibles.');
    const data = await response.json();
    if (!Array.isArray(data.features)) throw new Error('Sectores de Catastro no disponibles.');
    for (const feature of data.features) {
      const name = feature.attributes?.SCANOMBRE?.trim();
      const points: [number, number][] = feature.geometry?.rings?.flat() || [];
      if (!name || !points.length) continue;
      const longitudes = points.map(([longitude]) => longitude);
      const latitudes = points.map(([, latitude]) => latitude);
      const lng = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
      const lat = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
      if (inColombia(lat, lng)) barrios.push({ name, lat, lng });
    }
    if (!data.exceededTransferLimit || data.features.length === 0) return barrios;
  }
}

function addressKey(text: string) {
  return formatToDianAddress(text.split(',')[0]).replace(/[^A-Z0-9]/g, '');
}

async function searchCatastro(address: string, town: GeoSearchResult): Promise<GeocodeCandidate[]> {
  const parsed = parseColombianAddress(address);
  const match = /^(.*?)\s*#\s*(.*?)\s*-\s*(\d+)\s*$/.exec(parsed.eje_geocodificacion);
  if (!match || !parsed.formula_metrica) return [];
  const [, rawRoad, cross, number] = match;
  const road = formatToDianAddress(rawRoad);
  const quote = (value: string) => "'" + value.toUpperCase().replace(/'/g, "''") + "'";
  const plates = [`${cross} ${number}`, `${cross}-${number}`, `${cross} - ${number}`].map(quote);
  const url = new URL(CATASTRO_BOGOTA + '/34/query');
  url.search = new URLSearchParams({
    where: `PDONVIAL = ${quote(road)} AND PDOTEXTO IN (${plates.join(',')})`,
    outFields: 'PDOCODIGO,PDONVIAL,PDOTEXTO', outSR: '4326', returnGeometry: 'true', resultRecordCount: '25', f: 'json',
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5500) });
  if (!response.ok) return [];
  const data = await response.json();
  if (!Array.isArray(data.features)) return [];
  return data.features.flatMap((record: any): GeocodeCandidate[] => {
    const { x: lng, y: lat } = record.geometry || {};
    const { PDOCODIGO: id, PDONVIAL: route, PDOTEXTO: plate } = record.attributes || {};
    if (!inColombia(lat, lng) || typeof route !== 'string' || typeof plate !== 'string' ||
        addressKey(route + ' # ' + plate) !== addressKey(address)) return [];
    const label = `${address}, Bogotá D.C.`;
    return [{
      id: `catastro-${id}`, label, address, lat, lng,
      precision: 'EXACTA', locationType: 'ROOFTOP', score: 0, warnings: [],
      reasons: ['Placa domiciliaria de Catastro Bogotá (UAECD / IDECA).'],
      matchedComponents: { route, streetNumber: plate, locality: town.nombre, administrativeArea: town.departamento },
      step: 'a_normalizada',
    }];
  });
}

async function searchGoogle(address: string, barrio: string, town: GeoSearchResult, key: string): Promise<GeocodeCandidate[]> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  const params = new URLSearchParams({
    address: [address, barrio, town.nombre, town.departamento, 'Colombia'].filter(Boolean).join(', '),
    components: 'country:CO', region: 'co', language: 'es', key,
  });
  if (town.bbox) {
    const [[south, west], [north, east]] = town.bbox;
    params.set('bounds', `${south},${west}|${north},${east}`);
  }
  url.search = params.toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5500) });
  if (!response.ok) return [];
  const data = await response.json();
  if (data.status !== 'OK' || !Array.isArray(data.results)) return [];
  const parsed = parseColombianAddress(address);
  const requestedRoad = parsed.formula_metrica?.via_principal || address;
  return data.results.flatMap((result: any): GeocodeCandidate[] => {
    const { lat, lng } = result.geometry?.location || {};
    if (!inColombia(lat, lng) || !Array.isArray(result.address_components)) return [];
    const parts = result.address_components;
    const component = (type: string) => parts.find((item: any) => item.types?.includes(type));
    const namesMatch = (type: string, expected: string) => {
      const part = component(type);
      return part && [part.long_name, part.short_name].some((value) =>
        typeof value === 'string' && normalizeMunicipalName(value) === normalizeMunicipalName(expected)
      );
    };
    const sameRegion = namesMatch('administrative_area_level_1', town.departamento!);
    const sameTown = ['locality', 'administrative_area_level_2'].some((type) => namesMatch(type, town.nombre!));
    const sameDistrict = town.dane_code === '11001' && sameRegion;
    if (component('country')?.short_name !== 'CO' || !sameRegion || (!sameTown && !sameDistrict)) return [];

    const label = result.formatted_address || '';
    const route = component('route')?.long_name || '';
    const number = component('street_number')?.long_name || '';
    const exactAddress = Boolean(parsed.formula_metrica &&
      (addressKey(label) === addressKey(address) || (route && number && addressKey(`${route} # ${number}`) === addressKey(address))));
    const sameRoad = route && addressKey(route) === addressKey(requestedRoad);
    if (!exactAddress && (!sameRoad || number)) return [];
    const kind = result.geometry.location_type;
    const exact = exactAddress && kind === 'ROOFTOP' && !result.partial_match;
    const locationType: GoogleLocationType = exact ? 'ROOFTOP' : exactAddress ? 'RANGE_INTERPOLATED' : 'GEOMETRIC_CENTER';
    return [{
      id: `google-${result.place_id}`, label, address: label, lat, lng, locationType,
      precision: exact ? 'EXACTA' : 'APROXIMADA', score: 0,
      warnings: exact ? [] : ['Esta ubicación requiere confirmación en el mapa.'],
      reasons: ['Coincidencia de Google Geocoding.'],
      matchedComponents: {
        route, streetNumber: number, locality: town.nombre, administrativeArea: town.departamento,
        neighborhood: component('neighborhood')?.long_name || component('sublocality_level_1')?.long_name,
      },
      step: barrio ? 'b_barrio' : 'a_normalizada',
    }];
  });
}

export async function findAddressCandidates(address: string, barrio: string, town: GeoSearchResult): Promise<GeocodeCandidate[]> {
  if (town.dane_code === '11001') {
    const matches = await searchCatastro(address, town).catch(() => []);
    if (matches.length) return matches;
  }
  const key = process.env.GOOGLE_GEOCODING_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!key) return [];
  if (barrio) {
    const matches = await searchGoogle(address, barrio, town, key).catch(() => []);
    if (matches.some((match) => match.precision === 'EXACTA' &&
      normalizeNeighborhood(match.matchedComponents.neighborhood || '') === normalizeNeighborhood(barrio))) return matches;
    const unqualified = await searchGoogle(address, '', town, key).catch(() => []);
    return [...matches, ...unqualified];
  }
  return searchGoogle(address, '', town, key).catch(() => []);
}
