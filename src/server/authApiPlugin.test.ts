import assert from 'node:assert/strict';
import { mkdtempDisposableSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import nodemailer from 'nodemailer';

test('registro, proyecto, encuestas, pagos, invitaciones y recuperación comparten el estado del servidor', async (t) => {
  const directory = mkdtempDisposableSync(path.join(tmpdir(), 'votality-api-'));
  t.after(() => directory.remove());
  process.env.VOTALITY_DATA_DIR = directory.path;
  process.env.SMTP_USER = 'mailer@example.test';
  process.env.SMTP_PASS = 'test-password';
  const emails: string[] = [];
  let mailAvailable = true;
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail(message: { text: string }) {
      if (!mailAvailable) throw new Error('SMTP no disponible');
      emails.push(message.text);
    },
  }));
  const { createAuthMiddleware } = await import('./authApiPlugin');
  const { createWompiMiddleware } = await import('./wompiPlugin');
  const middleware = createAuthMiddleware();
  const payments = createWompiMiddleware({
    dataDir: directory.path,
    env: { WOMPI_SIMULATE_PAYMENTS: 'true' },
  });

  function request(method: string, url: string, body?: object, token?: string): Promise<{ status: number; body: any }> {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method, url, headers: token ? { authorization: 'Token ' + token } : {},
    });
    return new Promise((resolve, reject) => {
      const res = {
        statusCode: 200,
        setHeader() {},
        end(this: { statusCode: number }, raw: string) {
          resolve({ status: this.statusCode, body: JSON.parse(raw) });
        },
      };
      const next = (err?: unknown) => {
        reject(err || new Error('Ruta sin atender: ' + url));
      };
      if (url.startsWith('/api/wompi/')) {
        void payments(req as unknown as IncomingMessage, res as unknown as ServerResponse, next).catch(reject);
      } else {
        middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, next);
      }
    });
  }

  const email = 'directora@example.test';
  const password = 'Votality-test-123';
  const lastCode = () => emails.at(-1)?.match(/Votality es (\d{6})/)?.[1];
  assert.equal((await request('POST', '/api/auth/send-verification-code', { email })).status, 200);
  const codigo = lastCode();
  assert.ok(codigo);
  const registration = await request('POST', '/api/v1/auth/registro/', {
    email, codigo, password, nombre: 'Directora de prueba', tipo_plan: 'PREMIUM',
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.user.planTier, 'FREE');
  const { token } = registration.body;
  const users = () => JSON.parse(readFileSync(path.join(directory.path, 'users.json'), 'utf-8'));
  assert.equal(users()[0].password, undefined);
  assert.ok(users()[0].passwordHash);

  assert.equal((await request('POST', '/api/v1/proyecto/definir/', { nombre: 'Encuesta piloto' }, token)).status, 200);
  assert.equal((await request('GET', '/api/v1/auth/session/', undefined, token)).body.user.projectName, 'Encuesta piloto');
  const defaultTemplates = await request('GET', '/api/v1/plantillas/', undefined, token);
  assert.equal(defaultTemplates.body.results.length, 1);
  const template = await request('POST', '/api/v1/plantillas/', {
    nombre: 'Encuesta de barrio', responsabilidades: 'Captura de prueba', activa: true,
  }, token);
  assert.equal(template.status, 201);
  assert.equal(template.body.results.filter((item: { activa: boolean }) => item.activa).length, 1);
  const templateId = template.body.data.id;
  const update = await request('PUT', '/api/v1/plantillas/' + templateId + '/', { nombre: 'Formulario actualizado' }, token);
  assert.equal(update.body.data.nombre, 'Formulario actualizado');

  const survey = { id: 'web-survey', name: 'Participante de prueba', lat: 4.61, lng: -74.08, habeasDataAceptado: true };
  assert.equal((await request('POST', '/api/v1/surveys/', survey, token)).status, 201);
  assert.equal((await request('POST', '/api/v1/surveys/', survey, token)).status, 200);
  assert.equal((await request('GET', '/api/v1/surveys/', undefined, token)).body.total, 1);
  const relocated = await request('PUT', '/api/v1/surveys/web-survey/', { lat: 4.62 }, token);
  assert.equal(relocated.body.data.lat, 4.62);
  assert.equal((await request('DELETE', '/api/v1/surveys/web-survey/', undefined, token)).status, 200);

  assert.equal((await request('POST', '/api/v1/campana/invitar/', {}, token)).status, 409);
  const agreements = await request('GET', '/api/wompi/acceptance-token', undefined, token);
  assert.equal(agreements.body.simulated, true);
  const paymentRequest = {
    planCode: 'COMUNAL',
    paymentMethod: 'NEQUI',
    idempotencyKey: 'VOT-campana-nequi-test',
    phoneNumber: '3001234567',
    acceptanceToken: agreements.body.acceptance_token,
    personalDataToken: agreements.body.accept_personal_auth,
  };
  const payment = await request('POST', '/api/wompi/transactions', paymentRequest, token);
  assert.equal(payment.status, 201);
  assert.equal(payment.body.transaction.status, 'APPROVED');
  assert.equal(payment.body.transaction.simulated, true);
  assert.equal(payment.body.user.planTier, 'COMUNAL');
  assert.equal((await request('GET', '/api/v1/auth/session/', undefined, token)).body.user.planTier, 'COMUNAL');
  const invitation = await request('POST', '/api/v1/campana/invitar/', {}, token);
  assert.equal(invitation.status, 201);
  assert.equal((await request('GET', '/api/v1/invitacion/verificar/' + invitation.body.token + '/')).body.campana.nombre, 'Encuesta piloto');
  const join = { token: invitation.body.token, nombre_completo: 'Encuestador de prueba' };
  const interviewer = await request('POST', '/api/v1/campana/unirse/', join);
  assert.equal(interviewer.status, 201);
  assert.equal((await request('POST', '/api/v1/campana/unirse/', join)).status, 404);
  const fieldToken = interviewer.body.sessionToken;
  const active = await request('GET', '/api/v1/plantillas/activa/', undefined, fieldToken);
  assert.equal(active.body.data.id, templateId);
  const batch = { surveys: [{ ...survey, id: 'android-survey' }] };
  assert.equal((await request('POST', '/api/v1/surveys/sync-batch/', batch, fieldToken)).body.sincronizados, 1);
  assert.equal((await request('POST', '/api/v1/surveys/sync-batch/', batch, fieldToken)).body.sincronizados, 1);
  assert.equal((await request('GET', '/api/v1/surveys/', undefined, token)).body.total, 1);
  const team = await request('GET', '/api/v1/campana/entrevistadores/', undefined, token);
  assert.equal(team.body.activos[0].totalSurveys, 1);
  assert.equal((await request('GET', '/api/v1/mobile/overview/')).status, 401);
  assert.equal((await request('GET', '/api/v1/mobile/overview/', undefined, fieldToken)).status, 403);
  assert.equal((await request('GET', '/api/v1/surveys/', undefined, fieldToken)).status, 403);
  const mobile = await request('GET', '/api/v1/mobile/overview/', undefined, token);
  assert.equal(mobile.body.total, 1);
  assert.deepEqual(mobile.body.team, [{ nombre: 'Encuestador de prueba', total: 1 }]);
  assert.equal((await request('POST', '/api/v1/surveys/sync-batch/', { surveys: [{ ...survey, id: 'invalid-form', name: {} }] }, fieldToken)).body.rechazados, 1);
  assert.equal((await request('DELETE', '/api/v1/campana/entrevistador/' + team.body.activos[0].id + '/', undefined, token)).status, 200);
  assert.equal((await request('GET', '/api/v1/encuestador/session/', undefined, fieldToken)).status, 401);

  mailAvailable = false;
  assert.equal((await request('POST', '/api/v1/auth/recuperar-password/', { email })).status, 503);
  mailAvailable = true;
  assert.equal((await request('POST', '/api/v1/auth/recuperar-password/', { email })).status, 200);
  const reset = { email, codigo: lastCode(), nueva_contrasena: 'Votality-test-456' };
  assert.equal((await request('POST', '/api/v1/auth/confirmar-cambio-password/', reset)).status, 200);
  assert.equal((await request('POST', '/api/v1/auth/confirmar-cambio-password/', reset)).status, 400);
  assert.equal((await request('GET', '/api/v1/auth/session/', undefined, token)).status, 401);
  const login = await request('POST', '/api/v1/auth/login/', { email, password: reset.nueva_contrasena });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.planTier, 'COMUNAL');
  assert.equal(login.body.user.projectName, 'Encuesta piloto');
  const expiration = login.body.user.planExpiresAt;
  assert.ok(Date.parse(expiration) > Date.now());
  const samePayment = await request('POST', '/api/wompi/transactions', paymentRequest, login.body.token);
  assert.equal(samePayment.status, 200);
  assert.equal(samePayment.body.transaction.id, payment.body.transaction.id);
  assert.equal(samePayment.body.user.planExpiresAt, expiration);
  assert.equal((await request('DELETE', '/api/v1/plantillas/' + templateId + '/', undefined, login.body.token)).status, 200);
});
