import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findColombianMunicipality } from '../data/colombiaTerritoryData';
import { fetchMunicipalBarrios, findAddressCandidates } from './territorialProviders';

test('consulta y reutiliza barrios de la relación municipal de OSM con el código DIVIPOLA', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.match(url.searchParams.get('data') || '', /"divipola"="05001"/);
    return Response.json({ elements: [
      { tags: { name: 'San Javier' }, center: { lat: 6.25, lon: -75.62 } },
      { tags: { name: 'San Javier' }, lat: 6.25, lon: -75.62 },
      { tags: { name: 'Fuera del país' }, lat: 20, lon: -75 },
    ] });
  });
  const [first, second] = await Promise.all([fetchMunicipalBarrios('05001'), fetchMunicipalBarrios('05001')]);
  assert.deepEqual(first, [{ name: 'San Javier', lat: 6.25, lng: -75.62 }]);
  assert.deepEqual(first, second);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('usa las coordenadas de la placa domiciliaria de Bogotá', async (t) => {
  const town = findColombianMunicipality('Bogotá', 'Bogotá D.C.');
  assert.ok(town);
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.match(url.pathname, /\/34\/query$/);
    assert.match(url.searchParams.get('where') || '', /PDONVIAL = 'CL 73 SUR' AND PDOTEXTO IN \('80 15'/);
    return Response.json({ features: [{
      attributes: { PDOCODIGO: '123', PDONVIAL: 'CL 73 SUR', PDOTEXTO: '80 15' },
      geometry: { x: -74.1989, y: 4.6088 },
    }] });
  });
  const candidates = await findAddressCandidates('Calle 73 Sur # 80-15', 'Bosa Laureles', town);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].precision, 'EXACTA');
  assert.equal(candidates[0].lng, -74.1989);
});

test('el proveedor nacional descarta calles homónimas en otro municipio y placas distintas', async (t) => {
  const town = findColombianMunicipality('Medellín', 'Antioquia');
  assert.ok(town);
  const previous = process.env.GOOGLE_GEOCODING_API_KEY;
  process.env.GOOGLE_GEOCODING_API_KEY = 'example-test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_GEOCODING_API_KEY;
    else process.env.GOOGLE_GEOCODING_API_KEY = previous;
  });
  const addressResult = (townName: string, streetNumber: string, id: string) => ({
    place_id: id,
    formatted_address: 'Carrera 10 #' + streetNumber + ', ' + townName + ', Antioquia',
    geometry: { location: { lat: 6.25, lng: -75.59 }, location_type: 'ROOFTOP' },
    address_components: [
      { long_name: townName, types: ['locality'] },
      { long_name: 'Antioquia', types: ['administrative_area_level_1'] },
      { long_name: 'San Javier', types: ['neighborhood'] },
      { long_name: 'Carrera 10', types: ['route'] },
      { long_name: streetNumber, types: ['street_number'] },
      { short_name: 'CO', types: ['country'] },
    ],
  });
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.match(url.searchParams.get('address') || '', /San Javier, Medellín/);
    return Response.json({ status: 'OK', results: [
      addressResult('Envigado', '20-30', 'foreign'),
      addressResult('Medellín', '20-32', 'wrong-plate'),
      addressResult('Medellín', '20-30', 'correct'),
    ] });
  });
  const candidates = await findAddressCandidates('Carrera 10 # 20-30', 'San Javier', town);
  assert.deepEqual(candidates.map((item) => [item.id, item.precision]), [['google-correct', 'EXACTA']]);
});
