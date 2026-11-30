import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { activatePaidPlan, getAuthenticatedUser } from './authApiPlugin.ts';

export const WOMPI_PLAN_CATALOG_CENTS = {
  PREMIUM: { name: 'Plan Premium (Profesional)', amountInCents: 350000 * 100 },
  COMUNAL: { name: 'Plan Campaña Comunal', amountInCents: 3500000 * 100 },
  MUNICIPAL: { name: 'Plan Campaña Municipal', amountInCents: 9500000 * 100 },
  DEPARTAMENTAL: { name: 'Plan Campaña Departamental', amountInCents: 18000000 * 100 },
  ADDON_1000: { name: 'Paquete adicional de 1.000 pines', amountInCents: 350000 * 100 },
};

type PlanCode = keyof typeof WOMPI_PLAN_CATALOG_CENTS;
type PaymentMethod = 'CARD' | 'NEQUI' | 'PSE';
type PaymentStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' | 'EXPIRED';

export interface WompiTransactionRecord {
  id: string;
  reference: string;
  ownerId: string;
  planCode: PlanCode;
  planName: string;
  amountInCents: number;
  currency: 'COP';
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  customerEmail: string;
  createdAt: string;
  approvedAt?: string;
  updatedAt: string;
  simulated: boolean;
  statusMessage?: string;
  paymentUrl?: string;
}

type WompiTransaction = {
  id?: string;
  reference?: string;
  amount_in_cents?: number;
  currency?: string;
  status?: string;
  status_message?: string;
  finalized_at?: string;
  payment_method?: { extra?: { async_payment_url?: string } };
};

type Dependencies = {
  authenticate?: typeof getAuthenticatedUser;
  activatePlan?: typeof activatePaidPlan;
  fetch?: typeof fetch;
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
};

class PaymentError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function readTransactions(file: string): WompiTransactionRecord[] {
  if (!fs.existsSync(file)) return [];
  const records: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(records)) throw new Error('El historial de pagos no es una lista.');
  return records;
}

function saveTransaction(file: string, record: WompiTransactionRecord) {
  const others = readTransactions(file).filter((item) => item.reference !== record.reference);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporaryFile = file + '.tmp';
  fs.writeFileSync(temporaryFile, JSON.stringify([record, ...others], null, 2), 'utf8');
  fs.renameSync(temporaryFile, file);
}

export function computeWompiIntegritySignature(
  reference: string,
  amountInCents: number,
  currency: string,
  integritySecret: string
): string {
  return crypto.createHash('sha256').update(reference + amountInCents + currency + integritySecret).digest('hex');
}

export function verifyWompiEventSignature(eventBody: any, eventsSecret: string): boolean {
  const { checksum, properties } = eventBody?.signature || {};
  const timestamp = eventBody?.timestamp;
  if (typeof checksum !== 'string' || !/^[0-9a-f]{64}$/i.test(checksum) ||
      !Array.isArray(properties) || properties.length === 0 || !Number.isSafeInteger(timestamp) || !eventsSecret) {
    return false;
  }

  let concatenated = '';
  for (const property of properties) {
    if (typeof property !== 'string') return false;
    let value: any = eventBody?.data;
    for (const segment of property.split('.')) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, segment)) return false;
      value = value[segment];
    }
    if (!['number', 'string', 'boolean'].includes(typeof value)) return false;
    concatenated += String(value);
  }

  const expected = crypto.createHash('sha256').update(concatenated + timestamp + eventsSecret).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(checksum, 'hex'));
}

function isConfigured(value: string | undefined): value is string {
  return Boolean(value && value.trim().length >= 12 && !value.includes('XXXX'));
}

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function isPlanCode(value: string): value is PlanCode {
  return Object.hasOwn(WOMPI_PLAN_CATALOG_CENTS, value);
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return value === 'CARD' || value === 'PSE' || value === 'NEQUI';
}

function httpsUrl(value: string | undefined) {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function isActivePaidPlan(planTier: string, expiresAt?: string | null) {
  return isPlanCode(planTier) && planTier !== 'ADDON_1000' &&
    (!expiresAt || Date.parse(expiresAt) > Date.now());
}

async function parseJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 32_768) throw new PaymentError(413, 'La solicitud de pago es demasiado grande.');
    chunks.push(buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new PaymentError(400, 'La solicitud de pago no contiene JSON válido.');
  }
}

function sendJson(res: ServerResponse, status: number, payload: object) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function validateProviderTransaction(record: WompiTransactionRecord, provider: WompiTransaction) {
  if (!provider.id || (record.id && provider.id !== record.id) || provider.reference !== record.reference ||
      provider.amount_in_cents !== record.amountInCents || provider.currency !== record.currency) {
    throw new PaymentError(502, 'Wompi devolvió una transacción que no coincide con la orden.');
  }
}

export function createWompiMiddleware({
  authenticate = getAuthenticatedUser,
  activatePlan = activatePaidPlan,
  fetch: providerFetch = fetch,
  dataDir = process.env.VOTALITY_DATA_DIR || path.resolve(process.cwd(), 'backend', 'data'),
  env = process.env,
}: Dependencies = {}) {
  const file = path.join(dataDir, 'wompi_transactions.json');
  const activeRequests = new Set<string>();

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/wompi/')) return next();

    const { pathname } = url;
    const apiUrl = (env.WOMPI_API_URL || 'https://sandbox.wompi.co/v1').replace(/\/+$/, '');
    const { WOMPI_PUBLIC_KEY: publicKey, WOMPI_PRIVATE_KEY: privateKey, WOMPI_INTEGRITY_SECRET: integritySecret,
      WOMPI_EVENTS_SECRET: eventsSecret } = env;
    const simulate = env.WOMPI_SIMULATE_PAYMENTS === 'true' &&
      apiUrl === 'https://sandbox.wompi.co/v1' && env.WOMPI_ENV !== 'production';
    const configured = isConfigured(publicKey) && isConfigured(privateKey) && isConfigured(integritySecret);

    const providerRequest = (endpoint: string, options?: RequestInit) =>
      providerFetch(apiUrl + endpoint, { ...options, signal: AbortSignal.timeout(12_000) });
    const privateHeaders = { Authorization: 'Bearer ' + privateKey };

    function applyStatus(record: WompiTransactionRecord, provider: WompiTransaction) {
      validateProviderTransaction(record, provider);
      const latest = readTransactions(file).find((item) => item.reference === record.reference) || record;
      if (latest.status !== 'PENDING') return latest;

      const candidate = provider.status;
      const status = candidate === 'APPROVED' || candidate === 'DECLINED' || candidate === 'ERROR' ||
        candidate === 'EXPIRED' || candidate === 'VOIDED' ? candidate : 'PENDING';
      const updatedAt = new Date().toISOString();
      const finalizedAt = Date.parse(provider.finalized_at || '');
      const updated: WompiTransactionRecord = {
        ...latest,
        id: provider.id!,
        status,
        updatedAt,
        approvedAt: status === 'APPROVED' ? latest.approvedAt ||
          (Number.isFinite(finalizedAt) ? new Date(finalizedAt).toISOString() : updatedAt) : undefined,
        statusMessage: provider.status_message,
        paymentUrl: status === 'PENDING' ? httpsUrl(provider.payment_method?.extra?.async_payment_url) || latest.paymentUrl : undefined,
      };
      saveTransaction(file, updated);
      return updated;
    }

    function activateApproved(record: WompiTransactionRecord) {
      if (record.status !== 'APPROVED' || (record.simulated && !simulate)) return undefined;
      return activatePlan(record.ownerId, record.planCode, {
        reference: record.reference,
        createdAt: record.createdAt,
        activatedAt: record.approvedAt || record.updatedAt,
      });
    }

    function transactionResult(record: WompiTransactionRecord) {
      return { ok: true, transaction: record, user: activateApproved(record) };
    }

    async function fetchTransaction(id: string): Promise<WompiTransaction> {
      const response = await providerRequest('/transactions/' + encodeURIComponent(id), { headers: privateHeaders });
      const payload = await response.json();
      if (!response.ok || !payload.data) throw new PaymentError(502, 'No se pudo consultar el estado actual en Wompi.');
      return payload.data;
    }

    try {
      if (req.method === 'POST' && pathname === '/api/wompi/webhook') {
        if (!isConfigured(eventsSecret) || !configured) {
          throw new PaymentError(503, 'La recepción de eventos de Wompi aún no está configurada.');
        }
        const event = await parseJsonBody(req);
        if (!verifyWompiEventSignature(event, eventsSecret)) {
          throw new PaymentError(401, 'Firma de evento Wompi inválida.');
        }
        const eventData = event.data as { transaction?: { id?: string } } | undefined;
        const id = asString(eventData?.transaction?.id);
        if (event.event === 'transaction.updated' && id) {
          const provider = await fetchTransaction(id);
          const record = readTransactions(file).find((item) => !item.simulated && item.reference === provider.reference);
          if (record?.ownerId) activateApproved(applyStatus(record, provider));
        }
        return sendJson(res, 200, { ok: true });
      }

      const user = authenticate(req.headers);
      if (!user) throw new PaymentError(401, 'Inicia sesión para continuar con el pago.');
      if (user.role === 'ENCUESTADOR') throw new PaymentError(403, 'La cuenta de encuestador no puede comprar planes.');

      if (!simulate && !configured) throw new PaymentError(503, 'La pasarela de pagos aún no está configurada.');

      if (req.method === 'GET' && pathname === '/api/wompi/acceptance-token') {
        if (simulate) {
          return sendJson(res, 200, {
            ok: true, simulated: true, acceptance_token: 'sim_acceptance', accept_personal_auth: 'sim_personal_auth',
            permalink: 'https://wompi.co/assets/downloadble/reglamento-usuarios-colombia.pdf',
            personal_data_permalink: 'https://wompi.com/assets/downloadble/autorizacion-administracion-datos-personales.pdf',
          });
        }
        const response = await providerRequest('/merchants/info', { headers: { 'x-merchant-public-key': publicKey! } });
        const { data } = await response.json();
        const acceptance = data?.presigned_acceptance;
        const personalData = data?.presigned_personal_data_auth;
        if (!response.ok || !acceptance?.acceptance_token || !personalData?.acceptance_token ||
            !httpsUrl(acceptance.permalink) || !httpsUrl(personalData.permalink)) {
          throw new PaymentError(502, 'No se pudieron obtener los acuerdos vigentes de Wompi.');
        }
        return sendJson(res, 200, {
          ok: true, simulated: false, acceptance_token: acceptance.acceptance_token, permalink: acceptance.permalink,
          accept_personal_auth: personalData.acceptance_token, personal_data_permalink: personalData.permalink,
        });
      }

      if (req.method === 'GET' && pathname === '/api/wompi/pse/institutions') {
        if (simulate) return sendJson(res, 200, { ok: true, institutions: [{ code: '1', name: 'Banco de pruebas PSE' }] });
        const response = await providerRequest('/pse/financial_institutions', { headers: privateHeaders });
        const { data } = await response.json();
        if (!response.ok || !Array.isArray(data)) throw new PaymentError(502, 'No se pudo consultar el listado de bancos PSE.');
        const institutions = data.map((item) => ({
          code: String(item.financial_institution_code ?? item.code ?? ''),
          name: String(item.financial_institution_name ?? item.name ?? ''),
        })).filter(({ code, name }) => code && name);
        return sendJson(res, 200, { ok: true, institutions });
      }

      if (req.method === 'POST' && pathname === '/api/wompi/tokenize-card') {
        const body = await parseJsonBody(req);
        const number = asString(body.number).replace(/\s+/g, '');
        const cvc = asString(body.cvc);
        const expMonth = asString(body.exp_month);
        const expYear = asString(body.exp_year);
        const cardHolder = asString(body.card_holder);
        if (!/^\d{13,19}$/.test(number) || !/^\d{3,4}$/.test(cvc) || !/^(0[1-9]|1[0-2])$/.test(expMonth) ||
            !/^\d{2}$/.test(expYear) || !cardHolder) {
          throw new PaymentError(400, 'Datos de tarjeta inválidos o incompletos.');
        }
        if (simulate) return sendJson(res, 200, { ok: true, token: 'tok_test_' + crypto.randomBytes(10).toString('hex') });
        const response = await providerRequest('/tokens/cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + publicKey },
          body: JSON.stringify({ number, cvc, exp_month: expMonth, exp_year: expYear, card_holder: cardHolder }),
        });
        const result = await response.json();
        if (!response.ok || !result.data?.id) throw new PaymentError(400, result.error?.reason || 'No se pudo tokenizar la tarjeta.');
        return sendJson(res, 200, { ok: true, token: result.data.id });
      }

      if (req.method === 'GET' && pathname === '/api/wompi/transactions') {
        const reference = url.searchParams.get('reference');
        const records = readTransactions(file).filter((item) => item.ownerId === user.id && (!item.simulated || simulate));
        if (!reference) return sendJson(res, 200, { ok: true, transactions: records });
        const record = records.find((item) => item.reference === reference);
        if (!record) throw new PaymentError(404, 'No se encontró esta transacción.');
        const current = record.status === 'PENDING' && record.id && !record.simulated
          ? applyStatus(record, await fetchTransaction(record.id))
          : record;
        return sendJson(res, 200, transactionResult(current));
      }

      if (req.method === 'POST' && pathname === '/api/wompi/transactions') {
        const body = await parseJsonBody(req);
        const planCode = asString(body.planCode).toUpperCase();
        const method = asString(body.paymentMethod).toUpperCase();
        const reference = asString(body.idempotencyKey);
        if (!isPlanCode(planCode) || !isPaymentMethod(method) || !/^VOT-[A-Za-z0-9_-]{12,90}$/.test(reference)) {
          throw new PaymentError(400, 'El plan, el método de pago o la referencia no son válidos.');
        }

        const transactions = readTransactions(file);
        const duplicate = transactions.find((item) => item.reference === reference);
        if (duplicate) {
          if (duplicate.ownerId !== user.id || duplicate.planCode !== planCode || duplicate.simulated !== simulate) {
            throw new PaymentError(409, 'La referencia corresponde a otra operación.');
          }
          if (duplicate.status !== 'PENDING' || duplicate.id || activeRequests.has(reference)) {
            return sendJson(res, 200, transactionResult(duplicate));
          }
          if (duplicate.paymentMethod !== method) {
            throw new PaymentError(409, 'Reintenta la referencia pendiente con el método de pago original.');
          }
        }
        const pending = transactions.find((item) => item.reference !== reference && item.ownerId === user.id &&
          item.status === 'PENDING' && item.simulated === simulate);
        if (pending) {
          if (pending.planCode !== planCode) {
            throw new PaymentError(409, 'Hay otra compra pendiente. Revisa su estado antes de iniciar esta operación.');
          }
          return sendJson(res, 200, transactionResult(pending));
        }

        if (planCode === 'ADDON_1000' &&
            (!isActivePaidPlan(user.planTier, user.planExpiresAt) || user.addonPacks >= 3)) {
          throw new PaymentError(409, 'Los paquetes adicionales requieren un plan pago vigente y tienen un límite de tres por cuenta.');
        }

        const acceptanceToken = asString(body.acceptanceToken);
        const personalDataToken = asString(body.personalDataToken);
        if (!acceptanceToken || !personalDataToken) throw new PaymentError(400, 'Acepta ambos acuerdos de Wompi para continuar.');

        const paymentMethod: Record<string, string | number> = { type: method };
        const customerData: Record<string, string> = {};
        if (method === 'CARD') {
          const token = asString(body.cardToken);
          if (!token) throw new PaymentError(400, 'Falta tokenizar la tarjeta.');
          Object.assign(paymentMethod, { token, installments: 1 });
        } else {
          const phone = asString(body.phoneNumber).replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '');
          if (!/^3\d{9}$/.test(phone)) throw new PaymentError(400, 'Ingresa un celular colombiano de 10 dígitos.');
          if (method === 'NEQUI') {
            paymentMethod.phone_number = phone;
          } else {
            const docNumber = asString(body.docNumber);
            const bankCode = asString(body.bankCode);
            const docType = asString(body.docType);
            const fullName = asString(body.fullName);
            if (!/^\d{5,15}$/.test(docNumber) || !bankCode || !fullName || !['CC', 'CE', 'NIT'].includes(docType)) {
              throw new PaymentError(400, 'Completa los datos del titular y selecciona un banco PSE.');
            }
            Object.assign(paymentMethod, {
              user_type: docType === 'NIT' ? 1 : 0,
              user_legal_id_type: docType,
              user_legal_id: docNumber,
              financial_institution_code: bankCode,
              payment_description: 'Licencia Votality: ' + WOMPI_PLAN_CATALOG_CENTS[planCode].name,
            });
            Object.assign(customerData, { phone_number: '57' + phone, full_name: fullName });
          }
        }

        const timestamp = new Date().toISOString();
        const item = WOMPI_PLAN_CATALOG_CENTS[planCode];
        const record: WompiTransactionRecord = duplicate || {
          id: simulate ? 'sim_tx_' + crypto.randomBytes(8).toString('hex') : '',
          reference, ownerId: user.id, planCode, planName: item.name, amountInCents: item.amountInCents,
          currency: 'COP', paymentMethod: method, status: simulate ? 'APPROVED' : 'PENDING',
          customerEmail: user.email, createdAt: timestamp, approvedAt: simulate ? timestamp : undefined,
          updatedAt: timestamp, simulated: simulate,
        };
        saveTransaction(file, record);
        if (simulate) return sendJson(res, 201, transactionResult(record));

        activeRequests.add(reference);
        try {
          const response = await providerRequest('/transactions', {
            method: 'POST',
            headers: { ...privateHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              acceptance_token: acceptanceToken,
              accept_personal_auth: personalDataToken,
              amount_in_cents: record.amountInCents,
              currency: record.currency,
              customer_email: record.customerEmail,
              reference,
              signature: computeWompiIntegritySignature(reference, record.amountInCents, record.currency, integritySecret!),
              payment_method: paymentMethod,
              ...(method === 'PSE' ? { customer_data: customerData } : {}),
            }),
          });
          const result = await response.json();
          if (!response.ok || !result.data?.id) {
            const current = readTransactions(file).find((item) => item.reference === reference) || record;
            if (current.id || current.status !== 'PENDING') return sendJson(res, 200, transactionResult(current));
            const detail = asString(result.error?.reason) || 'Wompi no confirmó la creación de la transacción.';
            if (response.status >= 400 && response.status < 500 && !result.error?.messages?.reference) {
              const failed: WompiTransactionRecord = { ...current, status: 'ERROR', statusMessage: detail };
              saveTransaction(file, failed);
              return sendJson(res, 200, transactionResult(failed));
            }
            return sendJson(res, 202, transactionResult(current));
          }
          return sendJson(res, 201, transactionResult(applyStatus(record, result.data)));
        } finally {
          activeRequests.delete(reference);
        }
      }

      return sendJson(res, 404, { ok: false, detail: 'Ruta de pagos no encontrada.' });
    } catch (error) {
      if (error instanceof PaymentError) return sendJson(res, error.status, { ok: false, detail: error.message });
      return sendJson(res, 502, {
        ok: false,
        detail: 'No se pudo confirmar la operación. Consulta el estado de la referencia antes de intentar un nuevo pago.',
      });
    }
  };
}

export function wompiApiPlugin(): Plugin {
  return {
    name: 'votality-wompi-api',
    configureServer(server) {
      server.middlewares.use(createWompiMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createWompiMiddleware());
    },
  };
}
