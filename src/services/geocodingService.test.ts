import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildNormalizedAddress,
  haversineDistanceKm,
  scoreCandidate,
  geocodeCascade,
  getBarrioContext,
} from './geocodingService';
import { StructuredAddressInput, GeocodeCandidate } from './geocodingTypes';
import { COLOMBIA_MUNICIPIOS, getBarrioCoordinates, getBarriosPorMunicipio } from '../data/colombiaTerritoryData';

describe('Motor de Geocodificación y Verificación Territorial Colombia', () => {
  it('prefiere Bosa Laureles sobre el centro de la localidad de Bosa', async () => {
    assert.deepEqual(await getBarrioContext('Bosa Laureles', 'Bogotá', 'Bogotá D.C.'), {
      lat: 4.60935,
      lng: -74.1988,
    });
  });

  it('normaliza tildes y distingue barrios con nombres similares en otros municipios', () => {
    assert.deepEqual(getBarrioCoordinates('  Barrio Panama ', 'Campoalegre', 'Huila'), {
      lat: 2.68722,
      lng: -75.32194,
    });
    assert.equal(getBarrioCoordinates('Panamá', 'Bogotá', 'Bogotá D.C.'), null);
    assert.equal(getBarrioCoordinates('Panamá', 'Campoalegre', 'Antioquia'), null);
    assert.deepEqual(getBarrioCoordinates('Bosa Laureles', 'Bogotá D.C.', 'Bogotá D.C.'), {
      lat: 4.60935,
      lng: -74.1988,
    });
  });

  it('busca un barrio desconocido en la red sin confundirlo con un barrio de otro municipio', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({
      codigo: '11001', barrios: [{ name: 'Panamá', lat: 4.612, lng: -74.081 }],
    }));

    assert.deepEqual(await getBarrioContext('Panamá', 'Bogotá', 'Bogotá D.C.'), {
      lat: 4.612,
      lng: -74.081,
    });
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  it('mantiene separados los barrios en municipios homónimos de distintos departamentos', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string) => {
      const codigo = new URL(url, 'http://test.invalid').searchParams.get('codigo');
      const coordinates = codigo === '05400' ? { lat: 5.97, lng: -75.36 } : { lat: 4.53, lng: -76.10 };
      return Response.json({ codigo, barrios: [{ name: 'Sector de prueba', ...coordinates }] });
    });
    assert.deepEqual(await getBarrioContext('Sector de prueba', 'La Unión', 'Antioquia'), { lat: 5.97, lng: -75.36 });
    assert.deepEqual(await getBarrioContext('Sector de prueba', 'La Unión', 'Valle del Cauca'), { lat: 4.53, lng: -76.10 });
    assert.equal(await getBarrioContext('Panamá', 'Campoalegre', 'Antioquia'), null);
    assert.equal(fetchMock.mock.callCount(), 2);
  });

  it('incluye municipios de DIVIPOLA y evita rellenar territorios sin barrios registrados', () => {
    assert.equal(new Set(COLOMBIA_MUNICIPIOS.map((town) => town.dane_code)).size, 1122);
    assert.deepEqual(getBarriosPorMunicipio('Campoalegre', 'Antioquia'), []);
    assert.deepEqual(getBarriosPorMunicipio('Puerto Nariño', 'Amazonas'), []);
  });

  it('Paso 1: Construye la dirección normalizada sin placeholders ni textos residuales', () => {
    const input: StructuredAddressInput = {
      departamento: 'Bogotá D.C.',
      municipio: 'Bogotá',
      tipoVia: 'Calle',
      numeroVia: '73',
      letraVia: '',
      bis: false,
      cuadranteVia: 'Sur',
      numeroCruce: '80',
      letraCruce: '',
      cuadranteCruce: '',
      numeroPredio: '15',
      barrio: 'Bosa Laureles',
    };

    const normalized = buildNormalizedAddress(input);
    assert.equal(normalized, 'Calle 73 Sur # 80 - 15');
  });

  it('Paso 1b: Maneja sufijos de letras y bis correctamente', () => {
    const input: StructuredAddressInput = {
      departamento: 'Huila',
      municipio: 'Campoalegre',
      tipoVia: 'Calle',
      numeroVia: '23',
      letraVia: 'A',
      bis: true,
      cuadranteVia: '',
      numeroCruce: '6',
      letraCruce: 'B',
      cuadranteCruce: '',
      numeroPredio: '13',
      barrio: 'Panamá',
    };

    const normalized = buildNormalizedAddress(input);
    assert.equal(normalized, 'Calle 23 A Bis # 6 B - 13');
  });

  it('Paso 4: Penaliza fuertemente a candidatos que contradigan el cuadrante cardinal (ej: Sur vs Norte)', () => {
    const input: StructuredAddressInput = {
      departamento: 'Bogotá D.C.',
      municipio: 'Bogotá',
      tipoVia: 'Calle',
      numeroVia: '73',
      cuadranteVia: 'Sur',
      numeroCruce: '80',
      numeroPredio: '15',
      barrio: 'Bosa Laureles',
    };

    const candidateNorte: GeocodeCandidate = {
      id: 'c-norte',
      label: 'Calle 73 Norte # 80 - 15, Bogotá',
      address: 'calle 73 norte # 80 - 15, bogota',
      lat: 4.705,
      lng: -74.07,
      precision: 'APROXIMADA',
      locationType: 'RANGE_INTERPOLATED',
      score: 50,
      warnings: [],
      reasons: [],
      matchedComponents: {},
      step: 'a_normalizada',
    };

    const score = scoreCandidate(candidateNorte, input, { lat: 4.6075, lng: -74.1945 });
    assert.ok(candidateNorte.warnings.some((w) => w.includes('Sur pero el punto apunta al Norte')));
    assert.ok(score < 40);
  });

  it('Paso 4b: Bonifica cercanía estricta al centroide del barrio indicado', () => {
    const input: StructuredAddressInput = {
      departamento: 'Huila',
      municipio: 'Campoalegre',
      tipoVia: 'Calle',
      numeroVia: '23',
      numeroCruce: '6',
      numeroPredio: '13',
      barrio: 'Panamá',
    };

    const candidatePanama: GeocodeCandidate = {
      id: 'c-panama',
      label: 'Calle 23 # 6 - 13, Panamá, Campoalegre',
      address: 'calle 23 # 6 - 13, panama, campoalegre',
      lat: 2.6895,
      lng: -75.3245,
      precision: 'EXACTA',
      locationType: 'ROOFTOP',
      score: 50,
      warnings: [],
      reasons: [],
      matchedComponents: {},
      step: 'a_normalizada',
    };

    const score = scoreCandidate(candidatePanama, input, { lat: 2.6895, lng: -75.3245 });
    assert.ok(candidatePanama.distanceToBarrioKm !== undefined && candidatePanama.distanceToBarrioKm <= 0.1);
    assert.ok(score >= 90);
  });

  it('Paso 3: Caso Bosa Laureles queda en el sur de Bogotá (~4.6075, -74.1945), nunca en el norte', async () => {
    const input: StructuredAddressInput = {
      departamento: 'Bogotá D.C.',
      municipio: 'Bogotá',
      tipoVia: 'Calle',
      numeroVia: '73',
      cuadranteVia: 'Sur',
      numeroCruce: '80',
      numeroPredio: '15',
      barrio: 'Bosa Laureles',
    };

    const result = await geocodeCascade(input);
    assert.ok(result.selected.lat > 4.55 && result.selected.lat < 4.65);
    assert.ok(result.selected.lng < -74.15);
    assert.equal(result.selected.precision, 'APROXIMADA');
  });

  it('Paso 3b: Caso Campoalegre Panamá queda dentro de Campoalegre (~2.689, -75.324)', async () => {
    const input: StructuredAddressInput = {
      departamento: 'Huila',
      municipio: 'Campoalegre',
      tipoVia: 'Calle',
      numeroVia: '23',
      numeroCruce: '6',
      numeroPredio: '13',
      barrio: 'Panamá',
    };

    const result = await geocodeCascade(input);
    assert.ok(result.selected.lat > 2.65 && result.selected.lat < 2.72);
    assert.ok(result.selected.lng > -75.35 && result.selected.lng < -75.30);
    assert.equal(result.selected.precision, 'APROXIMADA');
  });

  it('envía la dirección con barrio y conserva el punto registrado, incluidos los cuadrantes', async (t) => {
    const marker = {
      id: 'test-plate', label: 'Calle 73 Sur # 80-15', address: 'Calle 73 Sur # 80-15',
      lat: 4.6088, lng: -74.1989, precision: 'EXACTA', locationType: 'ROOFTOP',
      score: 0, warnings: [], reasons: [], matchedComponents: { neighborhood: 'Bosa Laureles' },
      step: 'b_barrio',
    } satisfies GeocodeCandidate;
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      assert.equal(url, '/api/v1/geosearch/address');
      const body = JSON.parse(String(options.body));
      assert.equal(body.address, 'Calle 73 Sur # 80 - 15');
      assert.equal(body.barrio, 'Bosa Laureles');
      assert.equal(body.municipio, 'Bogotá');
      return Response.json({ candidates: [marker, {
        ...marker, id: 'north', label: 'Calle 73 Norte # 80-15', address: 'Calle 73 Norte # 80-15',
        lat: 4.70, lng: -74.07,
      }] });
    });
    const input = {
      municipio: 'Bogotá', departamento: 'Bogotá D.C.', barrio: 'Bosa Laureles',
      direccionTexto: 'CL 73 Sur # 80-15, Apto 301',
    };
    const result = await geocodeCascade(input);
    assert.equal(result.selected.id, marker.id);
    assert.equal(result.selected.precision, 'EXACTA');
    assert.equal(result.candidates.length, 1);
    assert.equal(input.direccionTexto, 'CL 73 Sur # 80-15, Apto 301');
  });
});

