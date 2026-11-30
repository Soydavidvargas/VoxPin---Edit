import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import {
  WOMPI_PLAN_CATALOG_CENTS,
  computeWompiIntegritySignature,
  createWompiMiddleware,
  verifyWompiEventSignature,
} from './wompiPlugin';

const freeUser = {
  id: 'user-alice', name: 'Alice', email: 'alice@example.test', phone: undefined, role: 'USUARIO_FREE',
  planTier: 'FREE', plan: { codigo: 'FREE', nombre: 'Básico', limite_encuestadores: 0, limite_pines: 10 },
  campana_id: 'camp_alice', projectName: undefined, addonPacks: 0,
};
const authenticate = (headers: IncomingMessage['headers']) =>
  headers.authorization === 'Token alice' ? freeUser : headers.authorization === 'Token bob'
    ? { ...freeUser, id: 'user-bob', email: 'bob@example.test' }
    : undefined;

type Middleware = ReturnType<typeof createWompiMiddleware>;

async function request(middleware: Middleware, method: string, url: string, body?: object, token?: string) {
  const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
    method, url, headers: token ? { authorization: 'Token ' + token } : {},
  });
  let response!: { status: number; body: any };
  const res = {
    statusCode: 200,
    setHeader() {},
    end(data: string) {
      response = { status: this.statusCode, body: JSON.parse(data) };
    },
  };
  await middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, () => {
    throw new Error('La ruta de Wompi no fue interceptada.');
  });
  return response;
}

function createOrder(reference: string) {
  return {
    planCode: 'PREMIUM', paymentMethod: 'PSE', idempotencyKey: reference,
    acceptanceToken: 'contract-terms', personalDataToken: 'contract-data',
    bankCode: '1', docType: 'CC', docNumber: '1098765432', phoneNumber: '3001234567', fullName: 'Alice',
  };
}

test('precios de Wompi en centavos y firma de integridad', () => {
  assert.deepEqual(Object.values(WOMPI_PLAN_CATALOG_CENTS).map((entry) => entry.amountInCents), [
    35_000_000, 350_000_000, 950_000_000, 1_800_000_000, 35_000_000,
  ]);
  const signature = computeWompiIntegritySignature('VOT-PREMIUM-123', 35_000_000, 'COP', 'integrity-secret-test');
  const expected = crypto.createHash('sha256').update('VOT-PREMIUM-12335000000COPintegrity-secret-test').digest('hex');
  assert.equal(signature, expected);
});

test('verifica la firma de Wompi y tolera los checksums hexadecimales en mayúscula', () => {
  const timestamp = 1_700_000_000;
  const eventsSecret = 'test-events-secret';
  const transaction = { id: 'tx_123', status: 'APPROVED', amount_in_cents: 35_000_000 };
  const text = transaction.id + transaction.status + transaction.amount_in_cents + timestamp + eventsSecret;
  const checksum = crypto.createHash('sha256').update(text).digest('hex').toUpperCase();
  const event = {
    event: 'transaction.updated', data: { transaction }, timestamp,
    signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'], checksum },
  };
  assert.ok(verifyWompiEventSignature(event, eventsSecret));
  assert.equal(verifyWompiEventSignature(event, 'incorrect-secret'), false);
});

test('los pagos simulados requieren habilitación explícita y una cuenta autenticada', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'votality-wompi-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const activatePlan = t.mock.fn(() => ({ ...freeUser, planTier: 'PREMIUM' }));
  const missingConfig = createWompiMiddleware({ authenticate, activatePlan, dataDir, env: {} });
  assert.equal((await request(missingConfig, 'GET', '/api/wompi/acceptance-token', undefined, 'alice')).status, 503);

  const simulation = createWompiMiddleware({
    authenticate, activatePlan, dataDir, env: { WOMPI_SIMULATE_PAYMENTS: 'true' },
  });
  const unauthorized = await request(simulation, 'POST', '/api/wompi/transactions', createOrder('VOT-simulation-order'));
  assert.equal(unauthorized.status, 401);
  const order = createOrder('VOT-simulation-order');
  const approved = await request(simulation, 'POST', '/api/wompi/transactions', order, 'alice');
  assert.equal(approved.status, 201);
  assert.equal(approved.body.transaction.status, 'APPROVED');
  assert.equal(approved.body.transaction.simulated, true);
  assert.equal(approved.body.user.planTier, 'PREMIUM');
  assert.equal(activatePlan.mock.callCount(), 1);

  const foreignOrder = await request(simulation, 'GET', '/api/wompi/transactions?reference=' + order.idempotencyKey, undefined, 'bob');
  assert.equal(foreignOrder.status, 404);
  const unavailableAddon = await request(simulation, 'POST', '/api/wompi/transactions', {
    ...order, idempotencyKey: 'VOT-simulation-addon', planCode: 'ADDON_1000',
  }, 'alice');
  assert.equal(unavailableAddon.status, 409);
  assert.equal(activatePlan.mock.callCount(), 1);
});

test('reutiliza la referencia cuando se pierde la respuesta inicial del proveedor', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'votality-wompi-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const order = createOrder('VOT-provider-order-recovery');
  const requests: string[] = [];
  const providerFetch: typeof fetch = async (_input, options) => {
    const body = JSON.parse(String(options?.body));
    requests.push(body.reference);
    if (requests.length === 1) throw new Error('La respuesta se perdió.');
    return Response.json({ data: {
      id: 'payment-recovered', reference: body.reference, amount_in_cents: 35_000_000, currency: 'COP', status: 'PENDING',
    } });
  };
  const activatePlan = t.mock.fn(() => ({ ...freeUser, planTier: 'PREMIUM' }));
  const middleware = createWompiMiddleware({
    authenticate, activatePlan, fetch: providerFetch, dataDir, env: {
      WOMPI_PUBLIC_KEY: 'public-key-test', WOMPI_PRIVATE_KEY: 'private-key-test', WOMPI_INTEGRITY_SECRET: 'integrity-secret-test',
    },
  });
  const first = await request(middleware, 'POST', '/api/wompi/transactions', order, 'alice');
  assert.equal(first.status, 502);
  const stored = await request(middleware, 'GET', '/api/wompi/transactions?reference=' + order.idempotencyKey, undefined, 'alice');
  assert.equal(stored.body.transaction.status, 'PENDING');
  assert.equal(stored.body.transaction.id, '');

  const recovered = await request(middleware, 'POST', '/api/wompi/transactions', order, 'alice');
  assert.equal(recovered.status, 201);
  assert.equal(recovered.body.transaction.id, 'payment-recovered');
  assert.deepEqual(requests, [order.idempotencyKey, order.idempotencyKey]);
  assert.equal(activatePlan.mock.callCount(), 0);
});

test('permite ampliaciones de campaña durante la vigencia, hasta tres compras', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'votality-wompi-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const activeCampaign = {
    ...freeUser,
    role: 'ADMIN_CAMPANA',
    planTier: 'MUNICIPAL',
    planExpiresAt: '2099-01-01T00:00:00.000Z',
    addonPacks: 2,
  };
  let account = activeCampaign;
  const activatePlan = t.mock.fn(() => {
    account = { ...account, addonPacks: 3 };
    return account;
  });
  const middleware = createWompiMiddleware({
    authenticate: () => account, activatePlan, dataDir, env: { WOMPI_SIMULATE_PAYMENTS: 'true' },
  });
  const purchase = (reference: string) => request(middleware, 'POST', '/api/wompi/transactions', {
    ...createOrder(reference), planCode: 'ADDON_1000',
  }, 'alice');
  account = { ...activeCampaign, planExpiresAt: '2000-01-01T00:00:00.000Z' };
  assert.equal((await purchase('VOT-campaign-addon-expired')).status, 409);
  account = activeCampaign;
  const accepted = await purchase('VOT-campaign-addon-active');
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.user.addonPacks, 3);
  assert.equal((await purchase('VOT-campaign-addon-limit')).status, 409);
  assert.equal(activatePlan.mock.callCount(), 1);
});

test('PSE usa los acuerdos vigentes, conserva la referencia y activa solo al confirmar el proveedor', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'votality-wompi-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const activatePlan = t.mock.fn((_id: string, _code: string, _payment?: { reference: string; activatedAt?: string }) =>
    ({ ...freeUser, planTier: 'PREMIUM' }));
  const order = createOrder('VOT-provider-order-pse');
  let status = 'PENDING';
  let providerPosts = 0;
  let providerReference = '';
  const env = {
    WOMPI_PUBLIC_KEY: 'public-key-test', WOMPI_PRIVATE_KEY: 'private-key-test',
    WOMPI_INTEGRITY_SECRET: 'integrity-secret-test', WOMPI_EVENTS_SECRET: 'events-secret-test',
  };
  const providerFetch: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    const headers = new Headers(options?.headers);
    if (url.pathname.endsWith('/merchants/info')) {
      assert.equal(headers.get('x-merchant-public-key'), env.WOMPI_PUBLIC_KEY);
      return Response.json({ data: {
        presigned_acceptance: { acceptance_token: 'contract-terms', permalink: 'https://wompi.example.test/terms' },
        presigned_personal_data_auth: { acceptance_token: 'contract-data', permalink: 'https://wompi.example.test/data' },
      } });
    }
    if (url.pathname.endsWith('/pse/financial_institutions')) {
      return Response.json({ data: [{ code: '1', name: 'Banco de pruebas PSE' }] });
    }
    assert.equal(headers.get('Authorization'), 'Bearer ' + env.WOMPI_PRIVATE_KEY);
    if (options?.method === 'POST') {
      providerPosts++;
      const body = JSON.parse(String(options.body));
      assert.equal(body.acceptance_token, 'contract-terms');
      assert.equal(body.accept_personal_auth, 'contract-data');
      assert.equal(body.customer_email, freeUser.email);
      assert.equal(body.payment_method.financial_institution_code, '1');
      providerReference = body.reference;
    }
    return Response.json({ data: {
      id: 'wompi-transaction-id', reference: providerReference, amount_in_cents: 35_000_000, currency: 'COP', status,
      finalized_at: '2026-11-30T20:12:00.000Z',
      payment_method: { extra: { async_payment_url: 'https://bank.example.test/authorize' } },
    } });
  };
  const middleware = createWompiMiddleware({ authenticate, activatePlan, fetch: providerFetch, dataDir, env });

  const agreements = await request(middleware, 'GET', '/api/wompi/acceptance-token', undefined, 'alice');
  assert.equal(agreements.body.accept_personal_auth, 'contract-data');
  const banks = await request(middleware, 'GET', '/api/wompi/pse/institutions', undefined, 'alice');
  assert.deepEqual(banks.body.institutions, [{ code: '1', name: 'Banco de pruebas PSE' }]);
  const pending = await request(middleware, 'POST', '/api/wompi/transactions', order, 'alice');
  assert.equal(pending.status, 201);
  assert.equal(pending.body.transaction.status, 'PENDING');
  assert.equal(pending.body.transaction.paymentUrl, 'https://bank.example.test/authorize');
  assert.equal(pending.body.user, undefined);
  assert.equal(activatePlan.mock.callCount(), 0);

  const duplicate = await request(middleware, 'POST', '/api/wompi/transactions', {
    ...order, idempotencyKey: 'VOT-provider-order-duplicate',
  }, 'alice');
  assert.equal(duplicate.body.transaction.reference, order.idempotencyKey);
  assert.equal(providerPosts, 1);

  status = 'DECLINED';
  const decline = await request(middleware, 'GET', '/api/wompi/transactions?reference=' + order.idempotencyKey, undefined, 'alice');
  assert.equal(decline.body.transaction.status, 'DECLINED');
  assert.equal(activatePlan.mock.callCount(), 0);

  status = 'PENDING';
  const retry = createOrder('VOT-provider-order-retry');
  const next = await request(middleware, 'POST', '/api/wompi/transactions', retry, 'alice');
  assert.equal(next.body.transaction.status, 'PENDING');
  assert.equal(providerPosts, 2);
  status = 'APPROVED';
  const approved = await request(middleware, 'GET', '/api/wompi/transactions?reference=' + retry.idempotencyKey, undefined, 'alice');
  assert.equal(approved.body.transaction.status, 'APPROVED');
  assert.equal(approved.body.transaction.approvedAt, '2026-11-30T20:12:00.000Z');
  assert.equal(approved.body.user.planTier, 'PREMIUM');
  assert.equal(activatePlan.mock.callCount(), 1);
  assert.equal(activatePlan.mock.calls[0].arguments[2]?.activatedAt, approved.body.transaction.approvedAt);
});
