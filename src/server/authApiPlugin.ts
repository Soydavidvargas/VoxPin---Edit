import type { Plugin } from 'vite';
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { findColombianMunicipality, getTerritorialSuggestions, reverseGeocodeLocal, searchTerritorialLocal } from '../data/colombiaTerritoryData.ts';
import { fetchMunicipalBarrios, findAddressCandidates } from './territorialProviders.ts';

dotenv.config();

const DATA_DIR = path.resolve(process.env.VOTALITY_DATA_DIR || path.join('backend', 'data'));
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SURVEYS_FILE = path.join(DATA_DIR, 'surveys.json');
const TEMPLATES_FILE = path.join(DATA_DIR, 'plantillas.json');
const OTP_FILE = path.join(DATA_DIR, 'otp_codes.json');
const INVITATIONS_FILE = path.join(DATA_DIR, 'invitaciones.json');

const DEFAULT_HABEAS_DATA_TEXT =
  'En cumplimiento de la Ley Estatutaria 1581 de 2012 y el Decreto 1377 de 2013 de Protección de Datos Personales de Colombia, autorizo de manera previa, expresa e informada el tratamiento, almacenamiento y análisis estadístico de los datos personales suministrados en esta encuesta exclusivamente para las finalidades de gestión territorial y estudio de opinión de la campaña, reservándome los derechos de conocer, actualizar, rectificar y suprimir mi información.';

const DEFAULT_TEMPLATE_FIELDS = [
  {
    id: 'nombre',
    label: 'Nombres y Apellidos',
    tipo: 'text',
    type: 'text',
    obligatorio: true,
    required: true,
    censurado: false,
    censurar: false,
    nativo: true,
    isDefault: true,
  },
  {
    id: 'cedula',
    label: 'Cédula de Ciudadanía',
    tipo: 'text',
    type: 'text',
    obligatorio: true,
    required: true,
    censurado: true,
    censurar: true,
    nativo: true,
    isDefault: true,
  },
  {
    id: 'direccion',
    label: 'Dirección',
    tipo: 'text',
    type: 'text',
    obligatorio: true,
    required: true,
    censurado: false,
    censurar: false,
    nativo: true,
    isDefault: true,
  },
];

function normalizeTemplateFields(rawCampos: any): any[] {
  const input = Array.isArray(rawCampos) ? rawCampos : [];
  const byId = new Map<string, any>();
  const customOrder: string[] = [];

  input.forEach((item: any, idx: number) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || `custom_${idx}`).trim();
    if (!id) return;
    const tipo = String(item.tipo || item.type || 'text').trim();
    const obligatorio = Boolean(
      item.obligatorio !== undefined ? item.obligatorio : item.required
    );
    const censurado = Boolean(
      item.censurado !== undefined
        ? item.censurado
        : item.censurar !== undefined
        ? item.censurar
        : id === 'cedula'
    );
    const nativo =
      id === 'nombre' ||
      id === 'cedula' ||
      id === 'direccion' ||
      Boolean(item.nativo !== undefined ? item.nativo : item.isDefault);
    let opciones: string[] | undefined = undefined;
    if (Array.isArray(item.opciones)) {
      opciones = item.opciones.map((o: any) => String(o).trim()).filter(Boolean);
    } else if (Array.isArray(item.options)) {
      opciones = item.options.map((o: any) => String(o).trim()).filter(Boolean);
    } else if (typeof item.opciones === 'string') {
      opciones = item.opciones.split(',').map((o: string) => o.trim()).filter(Boolean);
    } else if (typeof item.options === 'string') {
      opciones = item.options.split(',').map((o: string) => o.trim()).filter(Boolean);
    }

    const normalized: any = {
      id,
      label: String(item.label || id).trim(),
      tipo,
      type: tipo,
      obligatorio,
      required: obligatorio,
      censurado,
      censurar: censurado,
      nativo,
      isDefault: nativo,
    };
    if (opciones && opciones.length > 0) {
      normalized.opciones = opciones;
      normalized.options = opciones;
    }
    byId.set(id, normalized);
    if (!['nombre', 'cedula', 'direccion'].includes(id)) {
      customOrder.push(id);
    }
  });

  const ordered: any[] = [];
  for (const base of DEFAULT_TEMPLATE_FIELDS) {
    const existing = byId.get(base.id);
    if (existing) {
      ordered.push({ ...base, ...existing, nativo: true, isDefault: true });
    } else {
      ordered.push({ ...base });
    }
  }

  const seen = new Set(['nombre', 'cedula', 'direccion']);
  for (const cid of customOrder) {
    if (!seen.has(cid) && byId.has(cid)) {
      seen.add(cid);
      ordered.push(byId.get(cid));
    }
  }
  return ordered;
}

function formatTemplateResponse(tpl: any): any {
  const cId = tpl.campanaId || tpl.campana_id || 'camp_master_departamental';
  const clausula = String(
    tpl.clausula_habeas_data || tpl.habeasData?.textoLegal || DEFAULT_HABEAS_DATA_TEXT
  ).trim();
  const titulo = String(
    tpl.habeas_data_titulo ||
      tpl.habeasData?.titulo ||
      'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)'
  ).trim();

  return {
    ...tpl,
    campana_id: cId,
    campanaId: cId,
    campos: normalizeTemplateFields(tpl.campos),
    clausula_habeas_data: clausula,
    habeas_data_titulo: titulo,
    habeas_data_obligatorio: true,
    habeasData: {
      activo: true,
      titulo,
      textoLegal: clausula,
      requeridoEnMovil: true,
    },
    activa: Boolean(tpl.activa),
    actualizada_el: tpl.updatedAt || tpl.actualizada_el || new Date().toISOString(),
    updatedAt: tpl.updatedAt || tpl.actualizada_el || new Date().toISOString(),
  };
}

// Asegurar existencia del directorio de persistencia
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

interface StoredUser {
  id: string;
  name: string;
  email: string;
  password?: string;
  passwordHash?: string;
  sessions?: Record<string, number>;
  projectName?: string;
  paidPlan?: { reference: string; createdAt: string; activatedAt?: string };
  planExpiresAt?: string;
  addonReferences?: string[];
  phone?: string;
  role: string;
  planTier: string;
  plan: {
    codigo: string;
    nombre: string;
    limite_encuestadores: number;
    limite_pines: number;
  };
  campana_id?: string | null;
  createdAt: string;
}

interface StoredInvitation {
  id: string;
  token: string;
  campaignId: string;
  createdAt: string;
  usedAt?: string;
  revokedAt?: string;
  fieldUser?: StoredUser;
}

function readInvitations(): StoredInvitation[] {
  return readJson(INVITATIONS_FILE, []);
}

function saveInvitations(invitations: StoredInvitation[]) {
  writeJson(INVITATIONS_FILE, invitations);
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw error;
  }
}

function writeJson(file: string, value: unknown) {
  const pendingFile = `${file}.tmp`;
  fs.writeFileSync(pendingFile, JSON.stringify(value, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(pendingFile, file);
}

function readUsers(): StoredUser[] {
  return readJson(USERS_FILE, []);
}

function saveUsers(users: StoredUser[]): void {
  writeJson(USERS_FILE, users);
}

const PLAN_SPECS = {
  FREE: { codigo: 'FREE', nombre: 'Plan Gratuito / Básico', limite_encuestadores: 0, limite_pines: 100 },
  PREMIUM: { codigo: 'PREMIUM', nombre: 'Plan Premium', limite_encuestadores: 30, limite_pines: 1000 },
  COMUNAL: { codigo: 'COMUNAL', nombre: 'Campaña Comunal', limite_encuestadores: 15, limite_pines: 10000 },
  MUNICIPAL: { codigo: 'MUNICIPAL', nombre: 'Campaña Municipal', limite_encuestadores: 50, limite_pines: 50000 },
  DEPARTAMENTAL: { codigo: 'DEPARTAMENTAL', nombre: 'Campaña Departamental', limite_encuestadores: 200, limite_pines: 250000 },
} satisfies Record<string, StoredUser['plan']>;

function publicUser(user: StoredUser) {
  const expired = user.planExpiresAt !== undefined && Date.parse(user.planExpiresAt) <= Date.now();
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: expired && user.role !== 'ENCUESTADOR' ? 'USUARIO_FREE' : user.role,
    planTier: expired ? 'FREE' : user.planTier,
    plan: expired ? PLAN_SPECS.FREE : user.plan,
    campana_id: user.campana_id || `camp_${user.id}`,
    projectName: user.projectName,
    planExpiresAt: user.planExpiresAt,
    addonPacks: expired ? 0 : user.addonReferences?.length ?? 0,
  };
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

function verifiesPassword(user: StoredUser, password: string) {
  if (!user.passwordHash) return Boolean(user.password && user.password === password);
  const [salt, digest] = user.passwordHash.split(':');
  if (!salt || !/^[a-f0-9]{128}$/.test(digest || '')) return false;
  return timingSafeEqual(Buffer.from(digest, 'hex'), scryptSync(password, salt, 64));
}

function sessionKey(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function createSession(user: StoredUser) {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  user.sessions = Object.fromEntries(
    Object.entries(user.sessions || {}).filter(([, expires]) => expires > now).slice(-9)
  );
  const sessionDays = user.role === 'ENCUESTADOR' ? 30 : 7;
  user.sessions[sessionKey(token)] = now + sessionDays * 24 * 60 * 60 * 1000;
  return token;
}

function tokenFromHeaders(headers: IncomingHttpHeaders) {
  const token = /^(?:Token|Bearer) ([a-f0-9]{64})$/i.exec(headers.authorization || '')?.[1];
  const sessionHeader = headers['x-session-token'];
  return token || (typeof sessionHeader === 'string' && /^[a-f0-9]{64}$/.test(sessionHeader) ? sessionHeader : undefined);
}

export function getAuthenticatedUser(headers: IncomingHttpHeaders) {
  const token = tokenFromHeaders(headers);
  if (!token) return undefined;
  const key = sessionKey(token);
  const hasSession = (account: StoredUser) => (account.sessions?.[key] || 0) > Date.now();
  const accounts = readUsers();
  const account = accounts.find(hasSession);
  if (account) return publicUser(account);
  const invitation = readInvitations().find((item) => !item.revokedAt && item.fieldUser && hasSession(item.fieldUser));
  const owner = invitation && accounts.find((user) => user.campana_id === invitation.campaignId);
  if (!invitation?.fieldUser || !owner) return undefined;
  const campaign = publicUser(owner);
  if (campaign.planTier === 'FREE') return undefined;
  return { ...publicUser(invitation.fieldUser), plan: campaign.plan, planTier: campaign.planTier, addonPacks: campaign.addonPacks };
}

function plusCalendarMonths(timestamp: string, months: number) {
  const date = new Date(timestamp);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

export function activatePaidPlan(userId: string, planCode: string, payment?: StoredUser['paidPlan']) {
  const users = readUsers();
  const user = users.find((account) => account.id === userId && account.role !== 'ENCUESTADOR');
  if (!user) throw new Error('La cuenta asociada al pago ya no existe.');
  if (planCode === 'ADDON_1000') {
    if (!payment) throw new Error('El pago requiere una referencia válida.');
    const references = user.addonReferences || [];
    if (references.includes(payment.reference)) return publicUser(user);
    if (references.length >= 3) throw new Error('La cuenta ya alcanzó el límite de ampliaciones.');
    user.addonReferences = [...references, payment.reference];
  } else {
    if (planCode === 'FREE' || !Object.hasOwn(PLAN_SPECS, planCode)) throw new Error('Plan de pago no válido.');
    if (payment && user.paidPlan && (payment.reference === user.paidPlan.reference ||
      Date.parse(payment.createdAt) <= Date.parse(user.paidPlan.createdAt))) return publicUser(user);
    const approvedAt = payment?.activatedAt || payment?.createdAt || new Date().toISOString();
    const currentExpiration = user.planTier === planCode && user.planExpiresAt &&
      Date.parse(user.planExpiresAt) > Date.parse(approvedAt) ? user.planExpiresAt : approvedAt;
    user.plan = PLAN_SPECS[planCode as keyof typeof PLAN_SPECS];
    user.planTier = planCode;
    user.role = 'ADMIN_CAMPANA';
    user.paidPlan = payment;
    user.planExpiresAt = plusCalendarMonths(currentExpiration, planCode === 'PREMIUM' ? 1 : 6);
  }
  saveUsers(users);
  return publicUser(user);
}

function readSurveys(): any[] {
  return readJson(SURVEYS_FILE, []);
}

function saveSurveys(surveys: any[]): void {
  writeJson(SURVEYS_FILE, surveys);
}

function readTemplates(): any[] {
  return readJson(TEMPLATES_FILE, []);
}

function saveTemplates(templates: any[]): void {
  writeJson(TEMPLATES_FILE, templates);
}

interface StoredOtp {
  code: string;
  email: string;
  expiresAt: number;
  sentAt: number;
  attempts: number;
}

const OTP_TTL = 15 * 60 * 1000;
const OTP_RESEND_DELAY = 30 * 1000;
const registrationOtpKey = (email: string) => `registration:${email}`;
const recoveryOtpKey = (email: string) => `recovery:${email}`;

function matchesOtp(records: Record<string, StoredOtp>, key: string, code: string): boolean {
  const record = records[key];
  if (!record || Date.now() >= record.expiresAt || record.attempts >= 5 || !/^\d{6}$/.test(code)) return false;
  if (record.code === code) return true;
  record.attempts += 1;
  saveOtps(records);
  return false;
}

function issueOtp(records: Record<string, StoredOtp>, key: string, email: string): StoredOtp | undefined {
  const now = Date.now();
  if (now - (records[key]?.sentAt || 0) < OTP_RESEND_DELAY) return undefined;
  const record = { email, code: String(randomInt(100000, 1000000)), sentAt: now, expiresAt: now + OTP_TTL, attempts: 0 };
  records[key] = record;
  saveOtps(records);
  return record;
}

async function sendAuthCode(record: StoredOtp, flows: { subject: string; body: string; recovery?: boolean }) {
  const user = process.env.EMAIL_HOST_USER || process.env.SMTP_USER;
  const pass = process.env.EMAIL_HOST_PASSWORD || process.env.SMTP_PASS;
  if (!user || !pass) throw new Error('SMTP sin configurar.');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || process.env.EMAIL_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
  let resetLink = '';
  const frontendUrl = process.env.FRONTEND_URL || process.env.APP_URL;
  if (flows.recovery && frontendUrl) {
    const url = new URL('/login', frontendUrl);
    url.search = new URLSearchParams({ reset: '1', email: record.email, codigo: record.code }).toString();
    resetLink = `\n\nRestablece tu contraseña en ${url.href}`;
  }
  await transporter.sendMail({
    from: process.env.DEFAULT_FROM_EMAIL || process.env.SMTP_FROM || `Votality <${user}>`,
    to: record.email,
    subject: flows.subject,
    text: `${flows.body}\n\nTu código de Votality es ${record.code}. Es válido durante 15 minutos.${resetLink}`,
  });
}

function discardFailedOtp(key: string, record: StoredOtp) {
  const records = readOtps();
  if (records[key]?.sentAt !== record.sentAt) return;
  delete records[key];
  saveOtps(records);
}

function readOtps(): Record<string, StoredOtp> {
  return readJson(OTP_FILE, {});
}

function saveOtps(otps: Record<string, StoredOtp>): void {
  writeJson(OTP_FILE, otps);
}

function ensureDefaultTemplateForCampaign(campanaId: string): any[] {
  const all = readTemplates();
  const matching = all.filter((t) => (t.campanaId || t.campana_id) === campanaId);
  if (matching.length > 0) return matching.map(formatTemplateResponse);

  const defaultTemplate = formatTemplateResponse({
    id: `tpl_${campanaId}_default`,
    campanaId,
    campana_id: campanaId,
    nombre: 'Plantilla Maestra Territorial',
    responsabilidades:
      'Recolección en campo ejecutada por encuestadores autorizados desde la App Android Votality. Finalidad: caracterización sociodemográfica y georreferenciación de necesidades ciudadanas. Acceso exclusivo para el Director de Campaña en plataforma Web.',
    campos: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_FIELDS)),
    clausula_habeas_data: DEFAULT_HABEAS_DATA_TEXT,
    habeasData: {
      activo: true,
      titulo: 'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
      textoLegal: DEFAULT_HABEAS_DATA_TEXT,
      requeridoEnMovil: true,
    },
    activa: true,
    updatedAt: new Date().toISOString(),
  });

  all.push(defaultTemplate);
  saveTemplates(all);
  return [defaultTemplate];
}

async function parseJsonBody(req: IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 2 * 1024 * 1024) {
      throw Object.assign(new Error('La solicitud supera el tamaño permitido.'), { status: 413 });
    }
    chunks.push(buffer);
  }
  if (!size) return {};
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Devuelve el mismo error para JSON inválido y cuerpos con otro tipo.
  }
  throw Object.assign(new Error('Se esperaba un objeto JSON.'), { status: 400 });
}

function validCoordinates(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -4.3 && lat <= 13.5 && lng >= -81.8 && lng <= -66.8;
}

function pinLocation(lat: number, lng: number) {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function uniquePinLocations(surveys: any[], campaignId: string) {
  return new Set(surveys.filter((survey) => survey.campaignId === campaignId)
    .map((survey) => pinLocation(Number(survey.lat), Number(survey.lng))));
}

function sendJsonResponse(res: any, statusCode: number, data: any) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

export function createAuthMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
    void handleAuthRequest(req, res, next).catch((error) => {
      if (!res.headersSent && (error?.status === 400 || error?.status === 413)) {
        sendJsonResponse(res, error.status, { success: false, error: error.message });
        return;
      }
      console.error('[API Votality]', error instanceof Error ? error.message : 'Error de servidor.');
      if (res.headersSent) {
        next(error);
      } else {
        sendJsonResponse(res, 500, { success: false, error: 'No se pudo completar la operación.' });
      }
    });
  };
}

export function authApiPlugin(): Plugin {
  return {
    name: 'votality-auth-api-plugin',
    configureServer(server) {
      server.middlewares.use(createAuthMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createAuthMiddleware());
    },
  };
}

async function handleAuthRequest(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const url = parsedUrl.pathname;
  const route = url.replace(/^\/api\/(?:v1\/)?/, '').replace(/\/$/, '');
  const scopedResource = /^(surveys|plantillas)(\/|$)/.test(route);
  const teamRoute = route === 'campana/invitar' || /^campana\/(?:[^/]+\/)?entrevistadores$/.test(route) ||
    route.startsWith('campana/entrevistador/') || route === 'invitaciones';
  const session = scopedResource || teamRoute || route === 'encuestador/session'
    ? getAuthenticatedUser(req.headers) : undefined;
  if (scopedResource || teamRoute || route === 'encuestador/session') {
    if (!session) return sendJsonResponse(res, 401, { success: false, error: 'Inicia sesión para continuar.' });
    const fieldRoute = ['plantillas/activa', 'surveys/sync-batch', 'encuestador/session'].includes(route);
    if (session.role === 'ENCUESTADOR' && !fieldRoute) {
      return sendJsonResponse(res, 403, { success: false, error: 'Este recurso requiere acceso de director.' });
    }
  }

  const invitationMatch = /^invitacion\/(verificar|completar)\/([a-z0-9_]+)$/.exec(route);
  if (teamRoute || invitationMatch || route === 'campana/unirse' || route === 'encuestador/session') {
    const requestBody = req.method === 'POST' ? await parseJsonBody(req) : {};
    const invitations = readInvitations();
    const now = Date.now();
    const pending = (item: StoredInvitation) => !item.usedAt && !item.revokedAt &&
      now - Date.parse(item.createdAt) < 7 * 24 * 60 * 60 * 1000;
    const locateInvite = (token: unknown) => invitations.find((item) => token === item.token);
    const campaignUsers = readUsers();
    const ownerFor = (campaignId: string) => campaignUsers.find((user) => user.campana_id === campaignId);
    const invitationResponse = (item: StoredInvitation) => ({
      id: item.id,
      token: item.token,
      enlace: `/unirse/${item.token}`,
      url_invitacion: `/unirse/${item.token}`,
      creada_el: item.createdAt,
      usada: Boolean(item.usedAt),
      usada_el: item.usedAt,
      nombre_encuestador: item.fieldUser?.name,
      estado: item.usedAt ? 'Completada' : pending(item) ? 'Pendiente' : 'Vencida',
    });

    if (req.method === 'GET' && route === 'encuestador/session' && session?.role === 'ENCUESTADOR') {
      const owner = ownerFor(session.campana_id);
      if (!owner) return sendJsonResponse(res, 404, { success: false, error: 'Campaña no encontrada.' });
      return sendJsonResponse(res, 200, {
        success: true,
        encuestador: session,
        proyecto: { id: session.campana_id, nombre: owner.projectName || owner.plan.nombre, director: owner.name },
      });
    }

    if (invitationMatch?.[1] === 'verificar' && req.method === 'GET') {
      const invitation = locateInvite(invitationMatch[2]);
      const owner = invitation && ownerFor(invitation.campaignId);
      if (!invitation || !pending(invitation) || !owner || publicUser(owner).planTier === 'FREE') {
        return sendJsonResponse(res, 404, { valido: false, mensaje: 'La invitación ya no está disponible.' });
      }
      return sendJsonResponse(res, 200, {
        valido: true,
        usada: false,
        campana: { id: invitation.campaignId, nombre: owner.projectName || owner.plan.nombre, tipo_plan: owner.planTier },
      });
    }

    if (req.method === 'POST' && (route === 'campana/unirse' || invitationMatch?.[1] === 'completar')) {
      const invitation = locateInvite(invitationMatch?.[2] || requestBody.token);
      const owner = invitation && ownerFor(invitation.campaignId);
      if (!invitation || !pending(invitation) || !owner || publicUser(owner).planTier === 'FREE') {
        return sendJsonResponse(res, 404, { success: false, mensaje: 'La invitación ya no está disponible.' });
      }
      const name = String(requestBody.nombre_completo || requestBody.nombre || '').trim();
      if (!name || name.length > 180) {
        return sendJsonResponse(res, 400, { success: false, mensaje: 'Ingresa tu nombre completo.' });
      }
      const id = `enc_${randomBytes(12).toString('hex')}`;
      const phone = typeof requestBody.telefono === 'string' ? requestBody.telefono.trim().slice(0, 32) : '';
      const fieldUser: StoredUser = {
        id, name, email: '', phone, role: 'ENCUESTADOR', planTier: owner.planTier, plan: owner.plan,
        campana_id: invitation.campaignId, createdAt: new Date(now).toISOString(),
      };
      const token = createSession(fieldUser);
      invitation.usedAt = fieldUser.createdAt;
      invitation.fieldUser = fieldUser;
      saveInvitations(invitations);
      const project = { id: invitation.campaignId, nombre: owner.projectName || owner.plan.nombre, director: owner.name };
      return sendJsonResponse(res, 201, {
        success: true,
        mensaje: 'Te has unido a la campaña.',
        token,
        sessionToken: token,
        encuestador: { id, name, username: id, sessionToken: token, role: fieldUser.role, campaignId: invitation.campaignId, campaignName: project.nombre },
        proyecto: project,
      });
    }

    if (teamRoute && session) {
      const group = invitations.filter((item) => item.campaignId === session.campana_id && !item.revokedAt);
      if (req.method === 'POST' && route === 'campana/invitar') {
        const occupied = group.filter((item) => item.fieldUser || pending(item)).length;
        if (occupied >= session.plan.limite_encuestadores) {
          return sendJsonResponse(res, 409, { success: false, error: 'Límite de encuestadores alcanzado para este plan.' });
        }
        const id = randomBytes(24).toString('hex');
        const item = { id, token: `vot_${id}`, campaignId: session.campana_id, createdAt: new Date(now).toISOString() };
        saveInvitations([item, ...invitations]);
        return sendJsonResponse(res, 201, invitationResponse(item));
      }
      if (req.method === 'DELETE' && route.startsWith('campana/entrevistador/')) {
        const id = route.split('/').at(-1);
        const item = group.find((entry) => entry.id === id || entry.fieldUser?.id === id);
        if (!item) return sendJsonResponse(res, 404, { success: false, error: 'Integrante no encontrado.' });
        item.revokedAt = new Date(now).toISOString();
        saveInvitations(invitations);
        return sendJsonResponse(res, 200, { success: true });
      }
      if (req.method === 'GET' && route === 'invitaciones') {
        return sendJsonResponse(res, 200, { invitaciones: group.map(invitationResponse) });
      }
      if (req.method === 'GET' && route.endsWith('/entrevistadores')) {
        const surveys = readSurveys();
        const activos = group.flatMap(({ fieldUser }) => fieldUser ? [{
          id: fieldUser.id, nombre_completo: fieldUser.name, telefono: fieldUser.phone,
          totalSurveys: surveys.filter((item) => item.campaignId === session.campana_id && item.surveyorId === fieldUser.id).length,
        }] : []);
        return sendJsonResponse(res, 200, {
          activos,
          en_espera: group.filter(pending).map(invitationResponse),
          limite_cupos: session.plan.limite_encuestadores,
          tipo_plan: session.plan.nombre,
        });
      }
    }
    return sendJsonResponse(res, 405, { success: false, error: 'Operación no disponible.' });
  }

  // 1. REGISTRO DE USUARIOS (SOLO ADMINISTRADOR / DIRECTOR EN WEB)
  if (req.method === 'POST' && (url === '/api/v1/auth/registro/' || url === '/api/auth/registro/')) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const nombre = (body.nombre || body.name || '').trim();
    const password = (body.password || '').trim();
    const telefono = (body.telefono || body.phone || '').trim();

    if (!email || !email.includes('@')) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'Ingresa un correo electrónico válido.',
      });
    }

    if (!password || password.length < 6) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'La contraseña debe tener al menos 6 caracteres.',
      });
    }

    const users = readUsers();
    const existing = users.find((u) => u.email.toLowerCase() === email);

    if (existing) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'Ya existe una cuenta registrada con este correo electrónico. Inicia sesión con tus credenciales.',
      });
    }

    const codes = readOtps();
    if (!matchesOtp(codes, registrationOtpKey(email), String(body.codigo || body.code || '').trim())) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'El código es inválido o ha expirado. Solicita uno nuevo.',
      });
    }

    const campanaId = 'camp_' + randomBytes(12).toString('hex');
    const newUser: StoredUser = {
      id: 'usr_' + randomBytes(12).toString('hex'),
      name: nombre || email.split('@')[0],
      email,
      passwordHash: hashPassword(password),
      phone: telefono,
      role: 'USUARIO_FREE',
      planTier: 'FREE',
      plan: PLAN_SPECS.FREE,
      campana_id: campanaId,
      createdAt: new Date().toISOString(),
    };
    const token = createSession(newUser);
    ensureDefaultTemplateForCampaign(campanaId);
    saveUsers([...users, newUser]);
    delete codes[registrationOtpKey(email)];
    saveOtps(codes);

    return sendJsonResponse(res, 201, {
      success: true,
      token,
      user: publicUser(newUser),
    });
  }

  // 2. INICIO DE SESIÓN (SEPARACIÓN DE ROLES: WEB SOLO ADMINISTRADOR/DIRECTOR)
  if (req.method === 'POST' && (url === '/api/v1/auth/login/' || url === '/api/auth/login/')) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const password = (body.password || '').trim();
    const clientPlatform = (
      (req.headers['x-client-platform'] as string) ||
      body.client_platform ||
      'web'
    ).toLowerCase();

    const users = readUsers();
    const user = users.find((u) => u.email.toLowerCase() === email);

    if (!user || !verifiesPassword(user, password)) {
      return sendJsonResponse(res, 401, {
        success: false,
        error: 'Correo o contraseña incorrectos.',
      });
    }

    if (clientPlatform === 'web' && (user.role || '').toUpperCase() === 'ENCUESTADOR') {
      return sendJsonResponse(res, 403, {
        success: false,
        error:
          'Acceso restringido en Web: los Encuestadores de campo deben operar exclusivamente desde la aplicación móvil Android de Votality.',
      });
    }

    user.campana_id ||= 'camp_' + user.id;
    if (!user.passwordHash) {
      user.passwordHash = hashPassword(password);
      delete user.password;
    }

    const token = createSession(user);
    saveUsers(users);
    return sendJsonResponse(res, 200, { success: true, token, user: publicUser(user) });
  }

  if (req.method === 'GET' && url === '/api/v1/auth/session/') {
    const user = getAuthenticatedUser(req.headers);
    return user
      ? sendJsonResponse(res, 200, { success: true, user })
      : sendJsonResponse(res, 401, { success: false, error: 'Tu sesión ha expirado.' });
  }

  if (req.method === 'POST' && url === '/api/v1/auth/logout/') {
    const token = tokenFromHeaders(req.headers);
    if (token) {
      const key = sessionKey(token);
      const users = readUsers();
      const user = users.find((account) => account.sessions?.[key]);
      if (user?.sessions) {
        delete user.sessions[key];
        saveUsers(users);
      } else {
        const invitations = readInvitations();
        const fieldUser = invitations.find((invite) => invite.fieldUser?.sessions?.[key])?.fieldUser;
        if (fieldUser?.sessions) {
          delete fieldUser.sessions[key];
          saveInvitations(invitations);
        }
      }
    }
    return sendJsonResponse(res, 200, { success: true });
  }

  // 2.1 SOLICITAR RECUPERACIÓN DE CONTRASEÑA (ENVÍO VÍA GMAIL SMTP votalitynotify@gmail.com)
  if (
    req.method === 'POST' &&
    (url === '/api/v1/auth/recuperar-password/' ||
      url === '/api/v1/auth/recuperar-password' ||
      url === '/api/auth/recuperar-password/' ||
      url === '/api/auth/recuperar-password' ||
      url === '/api/v1/auth/password/solicitar/' ||
      url === '/api/v1/auth/password/solicitar' ||
      url === '/api/auth/password/solicitar/' ||
      url === '/api/auth/password/solicitar')
  ) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();

    if (!email || !email.includes('@')) {
      return sendJsonResponse(res, 400, {
        success: false,
        detail: 'Por favor ingresa un correo electrónico válido.',
        error: 'Por favor ingresa un correo electrónico válido.',
      });
    }

    const message = 'Si el correo está registrado, recibirás un código de recuperación en breve.';
    const user = readUsers().find((account) => account.email.toLowerCase() === email);
    if (user) {
      const key = recoveryOtpKey(email);
      const record = issueOtp(readOtps(), key, email);
      if (record) {
        try {
          await sendAuthCode(record, {
            subject: 'Recuperación de contraseña — Votality',
            body: 'Usa este código para actualizar la contraseña de tu cuenta.',
            recovery: true,
          });
        } catch {
          discardFailedOtp(key, record);
          return sendJsonResponse(res, 503, {
            success: false,
            error: 'El servicio de correo está temporalmente indisponible.',
          });
        }
      }
    }
    return sendJsonResponse(res, 200, { success: true, mensaje: message });
  }

  // 2.1.b ENVÍO DE CÓDIGO DE VERIFICACIÓN DE CORREO AL REGISTRARSE
  if (
    req.method === 'POST' &&
    (url === '/api/auth/send-verification-code' || url === '/api/auth/send-verification-code/')
  ) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();

    if (!email || !email.includes('@')) {
      return sendJsonResponse(res, 400, {
        success: false,
        detail: 'Ingresa un correo electrónico válido.',
      });
    }

    const key = registrationOtpKey(email);
    const record = issueOtp(readOtps(), key, email);
    if (!record) {
      return sendJsonResponse(res, 429, {
        success: false,
        detail: 'Espera 30 segundos antes de solicitar otro código.',
      });
    }
    try {
      await sendAuthCode(record, {
        subject: 'Verifica tu correo — Votality',
        body: 'Usa este código para finalizar el registro de tu cuenta.',
      });
    } catch {
      discardFailedOtp(key, record);
      return sendJsonResponse(res, 503, {
        success: false,
        detail: 'El servicio de correo está temporalmente indisponible.',
      });
    }
    return sendJsonResponse(res, 200, { success: true, ok: true });
  }

  // 2.1.c VERIFICAR CÓDIGO DE CORREO AL REGISTRARSE
  if (
    req.method === 'POST' &&
    (url === '/api/auth/verify-email-code' || url === '/api/auth/verify-email-code/')
  ) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || body.codigo || '').trim();

    if (!email || !code || code.length !== 6) {
      return sendJsonResponse(res, 400, {
        success: false,
        detail: 'Debes ingresar el código de 6 dígitos.',
      });
    }

    if (!matchesOtp(readOtps(), registrationOtpKey(email), code)) {
      return sendJsonResponse(res, 400, {
        success: false,
        detail: 'El código es inválido o ha expirado. Solicita uno nuevo.',
      });
    }
    return sendJsonResponse(res, 200, { success: true, ok: true });
  }

  // 2.2 VERIFICACIÓN DE CÓDIGO OTP
  if (
    req.method === 'POST' &&
    (url === '/api/v1/auth/password/verificar/' ||
      url === '/api/v1/auth/password/verificar' ||
      url === '/api/auth/password/verificar/' ||
      url === '/api/auth/password/verificar')
  ) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const codigo = (body.codigo || body.code || '').trim();

    if (!email || !codigo || codigo.length !== 6) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'Ingresa el código completo de 6 dígitos.',
      });
    }

    if (!matchesOtp(readOtps(), recoveryOtpKey(email), codigo)) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'El código es inválido o ha expirado. Solicita uno nuevo.',
      });
    }
    return sendJsonResponse(res, 200, { success: true, mensaje: 'Código verificado correctamente.' });
  }

  // 2.3 RESTABLECER CONTRASEÑA DEFINITIVA
  if (
    req.method === 'POST' &&
    (url === '/api/v1/auth/confirmar-cambio-password/' ||
      url === '/api/v1/auth/confirmar-cambio-password' ||
      url === '/api/auth/confirmar-cambio-password/' ||
      url === '/api/auth/confirmar-cambio-password' ||
      url === '/api/v1/auth/password/restablecer/' ||
      url === '/api/v1/auth/password/restablecer' ||
      url === '/api/auth/password/restablecer/' ||
      url === '/api/auth/password/restablecer')
  ) {
    const body = await parseJsonBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const codigo = (body.codigo || body.token || body.code || '').trim();
    const nuevaClave = (
      body.nueva_contrasena ||
      body.nueva_clave ||
      body.newPassword ||
      body.password ||
      ''
    ).trim();

    if (!email || !nuevaClave || nuevaClave.length < 6) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'La nueva contraseña debe tener al menos 6 caracteres.',
      });
    }

    const otps = readOtps();
    const key = recoveryOtpKey(email);
    const users = readUsers();
    const user = users.find((account) => account.email.toLowerCase() === email);
    if (!user || !matchesOtp(otps, key, codigo)) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'El código es inválido o ha expirado. Solicita uno nuevo.',
      });
    }

    user.passwordHash = hashPassword(nuevaClave);
    delete user.password;
    delete user.sessions;
    saveUsers(users);
    delete otps[key];
    saveOtps(otps);
    return sendJsonResponse(res, 200, { success: true, mensaje: 'Tu contraseña ha sido restablecida.' });
  }

  if (req.method === 'GET' && route === 'mobile/overview') {
    const director = getAuthenticatedUser(req.headers);
    if (!director || director.role === 'ENCUESTADOR') {
      return sendJsonResponse(res, director ? 403 : 401, { success: false, error: 'Inicia sesión como administrador.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    const totals = new Map<string, number>();
    let total = 0;
    for (const survey of readSurveys()) {
      if (survey.campaignId !== director.campana_id) continue;
      total++;
      totals.set(survey.surveyorId, (totals.get(survey.surveyorId) || 0) + 1);
    }
    const team = readInvitations().flatMap((invite) => {
      if (invite.campaignId !== director.campana_id || invite.revokedAt || !invite.fieldUser) return [];
      return [{ nombre: invite.fieldUser.name, total: totals.get(invite.fieldUser.id) || 0 }];
    });
    return sendJsonResponse(res, 200, {
      success: true, total, team, planTier: director.planTier, plan: director.plan.nombre,
    });
  }

  if (req.method === 'POST' && /^\/api\/(?:v1\/)?campana\/upgrade\/?$/.test(url)) {
    return sendJsonResponse(res, 409, {
      success: false,
      error: 'Completa el pago desde la pantalla de suscripción.',
    });
  }

  if (req.method === 'POST' && /^\/api\/(?:v1\/)?proyecto\/definir\/?$/.test(url)) {
    const session = getAuthenticatedUser(req.headers);
    if (!session || session.role === 'ENCUESTADOR') {
      return sendJsonResponse(res, 401, { success: false, error: 'Inicia sesión para configurar tu proyecto.' });
    }
    const body = await parseJsonBody(req);
    const name = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!name || name.length > 180) {
      return sendJsonResponse(res, 400, { success: false, error: 'Ingresa un nombre de hasta 180 caracteres.' });
    }
    const users = readUsers();
    const user = users.find((account) => account.id === session.id);
    if (!user) return sendJsonResponse(res, 401, { success: false, error: 'Tu sesión ha expirado.' });
    user.projectName = name;
    saveUsers(users);
    return sendJsonResponse(res, 200, { success: true, nombre: name });
  }

  // =========================================================================
  // GESTIÓN DE PLANTILLAS DE ENCUESTA (RESPONSABILIDADES, CENSURA, HABEAS DATA)
  // =========================================================================

  // GET /api/v1/plantillas/activa/?campana_id=... -> Endpoint dedicado para App Android
  if (
    req.method === 'GET' &&
    (url === '/api/v1/plantillas/activa/' ||
      url === '/api/v1/plantillas/activa' ||
      url === '/api/plantillas/activa/' ||
      url === '/api/plantillas/activa')
  ) {
    const campanaId = session!.campana_id;

    const templates = ensureDefaultTemplateForCampaign(campanaId);
    const active = templates.find((t) => t.activa) || templates[0];
    const formatted = formatTemplateResponse(active);
    return sendJsonResponse(res, 200, {
      success: true,
      campana_id: campanaId,
      plantilla: formatted,
      data: formatted,
    });
  }

  // GET /api/v1/plantillas/?campana_id=...
  if (req.method === 'GET' && (url === '/api/v1/plantillas/' || url === '/api/v1/plantillas' || url === '/api/plantillas/' || url === '/api/plantillas')) {
    const campanaId = session!.campana_id;

    const templates = ensureDefaultTemplateForCampaign(campanaId);
    return sendJsonResponse(res, 200, {
      success: true,
      campana_id: campanaId,
      results: templates,
    });
  }

  // POST /api/v1/plantillas/ -> Crear SIEMPRE una nueva plantilla independiente (sin sobrescribir previas)
  if (req.method === 'POST' && (url === '/api/v1/plantillas/' || url === '/api/v1/plantillas' || url === '/api/plantillas/' || url === '/api/plantillas')) {
    const body = await parseJsonBody(req);
    const campanaId = session!.campana_id;

    const nombre = (body.nombre || '').trim();
    const responsabilidades = (body.responsabilidades || '').trim();
    if (!nombre || !responsabilidades) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'El nombre de la plantilla y la descripción de responsabilidades son obligatorios.',
      });
    }

    const all = readTemplates();
    const makeActive = body.activa !== false;
    if (makeActive) {
      all.forEach((t) => {
        if ((t.campanaId || t.campana_id) === campanaId) t.activa = false;
      });
    }

    const clausulaTexto = String(
      body.clausula_habeas_data || body.habeasData?.textoLegal || DEFAULT_HABEAS_DATA_TEXT
    ).trim();

    const newTemplate = formatTemplateResponse({
      id: body.id && String(body.id).trim() ? String(body.id).trim() : `tpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      campanaId,
      campana_id: campanaId,
      nombre,
      responsabilidades,
      campos: normalizeTemplateFields(body.campos),
      clausula_habeas_data: clausulaTexto,
      habeas_data_titulo:
        body.habeas_data_titulo ||
        body.habeasData?.titulo ||
        'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
      activa: makeActive,
      updatedAt: new Date().toISOString(),
    });

    all.push(newTemplate);
    saveTemplates(all);

    return sendJsonResponse(res, 201, {
      success: true,
      data: newTemplate,
      results: all.filter((t) => (t.campanaId || t.campana_id) === campanaId).map(formatTemplateResponse),
    });
  }

  // PUT / DELETE /api/v1/plantillas/:id/
  const templateIdMatch = url.match(/^\/api\/(?:v1\/)?plantillas\/(?:([^\/]+)\/?)?$/);
  if (req.method === 'PUT' && templateIdMatch) {
    const rawTplId = templateIdMatch[1];
    const tplId = rawTplId ? decodeURIComponent(rawTplId) : null;
    const body = await parseJsonBody(req);
    const all = readTemplates();
    const campanaId = session!.campana_id;
    const idx = all.findIndex((t) =>
      (t.campanaId || t.campana_id) === campanaId && (tplId ? String(t.id) === tplId : t.activa)
    );

    if (idx === -1) {
      return sendJsonResponse(res, 404, {
        success: false,
        error: 'Plantilla no encontrada.',
      });
    }

    if (body.activa === true) {
      all.forEach((t) => {
        if ((t.campanaId || t.campana_id) === campanaId) t.activa = false;
      });
    }

    const clausulaTexto = String(
      body.clausula_habeas_data !== undefined
        ? body.clausula_habeas_data
        : body.habeasData?.textoLegal !== undefined
        ? body.habeasData.textoLegal
        : all[idx].clausula_habeas_data || all[idx].habeasData?.textoLegal || DEFAULT_HABEAS_DATA_TEXT
    ).trim();

    const updated = formatTemplateResponse({
      ...all[idx],
      campanaId,
      campana_id: campanaId,
      nombre: body.nombre !== undefined ? String(body.nombre).trim() : all[idx].nombre,
      responsabilidades:
        body.responsabilidades !== undefined
          ? String(body.responsabilidades).trim()
          : all[idx].responsabilidades,
      campos: Array.isArray(body.campos) ? normalizeTemplateFields(body.campos) : all[idx].campos,
      clausula_habeas_data: clausulaTexto,
      habeas_data_titulo:
        body.habeas_data_titulo ||
        body.habeasData?.titulo ||
        all[idx].habeas_data_titulo ||
        all[idx].habeasData?.titulo ||
        'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
      activa: body.activa !== undefined ? Boolean(body.activa) : all[idx].activa,
      updatedAt: new Date().toISOString(),
    });

    all[idx] = updated;
    saveTemplates(all);

    return sendJsonResponse(res, 200, {
      success: true,
      data: updated,
      results: all.filter((t) => (t.campanaId || t.campana_id) === campanaId).map(formatTemplateResponse),
    });
  }

  if (req.method === 'DELETE' && templateIdMatch) {
    const tplId = decodeURIComponent(templateIdMatch[1]);
    const all = readTemplates();
    const target = all.find((t) => String(t.id) === tplId && (t.campanaId || t.campana_id) === session!.campana_id);
    if (!target) {
      return sendJsonResponse(res, 404, { success: false, error: 'Plantilla no encontrada.' });
    }

    const sameCampaign = all.filter((t) => t.campanaId === target.campanaId);
    if (sameCampaign.length <= 1) {
      return sendJsonResponse(res, 400, {
        success: false,
        error: 'Debe existir al menos una plantilla activa para la campaña.',
      });
    }

    const remaining = all.filter((t) => t !== target);
    if (target.activa) {
      const nextForCampaign = remaining.find((t) => t.campanaId === target.campanaId);
      if (nextForCampaign) nextForCampaign.activa = true;
    }
    saveTemplates(remaining);

    return sendJsonResponse(res, 200, {
      success: true,
      deletedId: tplId,
      results: remaining.filter((t) => t.campanaId === target.campanaId).map(formatTemplateResponse),
    });
  }

  // =========================================================================
  // GESTIÓN DE ENCUESTAS (API MAESTRA ÚNICA FILTRADA ESTRICTAMENTE POR campana_id)
  // =========================================================================

  // POST /api/v1/surveys/sync-batch/ -> Sincronización por lotes desde la App Móvil Android
  if (
    req.method === 'POST' &&
    (url === '/api/v1/surveys/sync-batch/' || url === '/api/v1/surveys/sync-batch' || url === '/api/surveys/sync-batch/')
  ) {
    const body = await parseJsonBody(req);
    const batch = body.encuestas || body.surveys;
    if (!Array.isArray(batch) || !batch.length || batch.length > 500) {
      return sendJsonResponse(res, 400, { success: false, error: 'Envía entre 1 y 500 encuestas por lote.' });
    }
    const campanaId = session!.campana_id;

    const list = readSurveys();
    const maxPins = session!.plan.limite_pines + session!.addonPacks * 1000;
    const campaignSurveys = new Map(list.filter((item) => item.campaignId === campanaId).map((item) => [String(item.id), item]));
    const locations = uniquePinLocations(list, campanaId);
    const campaignTemplates = ensureDefaultTemplateForCampaign(campanaId);
    const activeTemplate = campaignTemplates.find((t) => t.activa) || campaignTemplates[0];
    const inserted: any[] = [];
    const rejected: any[] = [];

    for (const item of batch) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(item.id)) {
        rejected.push({ id: null, error: 'Cada encuesta debe tener un identificador de sincronización.' });
        continue;
      }
      const existing = campaignSurveys.get(item.id);
      if (existing) {
        if (existing.surveyorId === session!.id) inserted.push(existing);
        else rejected.push({ id: item.id, error: 'El identificador ya está en uso.' });
        continue;
      }
      if ((item.habeasDataAceptado ?? item.habeas_data_aceptado) !== true) {
        rejected.push({
          id: item.id || null,
          error: 'Autorización Habeas Data (Ley 1581 de 2012) obligatoria.',
        });
        continue;
      }
      const rawName = item.name ?? item.nombre_completo;
      const rawAddress = item.address ?? item.direccion ?? '';
      if (typeof rawName !== 'string' || !rawName.trim() || rawName.length > 180 ||
          typeof rawAddress !== 'string' || rawAddress.length > 300 ||
          (item.answers !== undefined && (!item.answers || Array.isArray(item.answers) || typeof item.answers !== 'object'))) {
        rejected.push({ id: item.id, error: 'Revisa los datos de la encuesta.' });
        continue;
      }
      const lat = Number(item.lat ?? item.latitude);
      const lng = Number(item.lng ?? item.longitude);
      const location = pinLocation(lat, lng);
      if (!validCoordinates(lat, lng) || (!locations.has(location) && locations.size >= maxPins)) {
        rejected.push({ id: item.id, error: 'Coordenadas inválidas o cupo de encuestas agotado.' });
        continue;
      }
      const newSurvey = {
        id: item.id,
        campaignId: campanaId,
        plantillaId: item.plantillaId || item.plantilla_id || activeTemplate?.id || null,
        name: rawName.trim(),
        cedula: (item.cedula || item.answers?.cedula || '').toString().trim(),
        address: rawAddress.trim(),
        lat,
        lng,
        answers: {
          ...(item.answers || {}),
          cedula: (item.cedula || item.answers?.cedula || '').toString().trim(),
        },
        habeasDataAceptado: true,
        fuente: item.fuente === 'gps' ? 'gps' : undefined,
        nivel_precision: item.nivel_precision === 'EXACTA' || item.nivel_precision === 'APROXIMADA' ? item.nivel_precision : undefined,
        surveyorId: session!.id,
        surveyorName: session!.name,
        censusSector: item.censusSector || '',
        departamento: item.departamento || '',
        municipio: item.municipio || '',
        barrio: item.barrio || '',
        createdAt: item.createdAt || new Date().toISOString(),
      };
      list.unshift(newSurvey);
      locations.add(location);
      campaignSurveys.set(item.id, newSurvey);
      inserted.push(newSurvey);
    }

    saveSurveys(list);
    return sendJsonResponse(res, 201, {
      success: true,
      sincronizados: inserted.length,
      rechazados: rejected.length,
      rechazos: rejected,
      ids: inserted.map((survey) => survey.id),
      results: inserted,
    });
  }

  // GET /api/v1/surveys/?campana_id=... -> Listar pines vinculados exclusivamente a campana_id
  if (req.method === 'GET' && route === 'surveys') {
    const list = readSurveys();
    const campaignFilter = session!.campana_id;
    const filtered = list.filter((survey) => survey.campaignId === campaignFilter);

    return sendJsonResponse(res, 200, {
      success: true,
      campana_id: campaignFilter || null,
      total: filtered.length,
      results: filtered,
    });
  }

  // POST /api/v1/surveys/ -> Crear encuesta vinculada a campana_id
  if (req.method === 'POST' && route === 'surveys') {
    const body = await parseJsonBody(req);
    const list = readSurveys();
    const campaignId = session!.campana_id;
    const lat = Number(body.lat ?? body.latitude);
    const lng = Number(body.lng ?? body.longitude);
    const existing = typeof body.id === 'string' && list.find((survey) => survey.campaignId === campaignId && survey.id === body.id);
    if (existing) return sendJsonResponse(res, 200, { success: true, data: existing });
    if (!validCoordinates(lat, lng) || (body.habeasDataAceptado ?? body.habeas_data_aceptado) !== true) {
      return sendJsonResponse(res, 400, { success: false, error: 'Se requieren coordenadas válidas y autorización de tratamiento de datos.' });
    }
    const locations = uniquePinLocations(list, campaignId);
    const maxPins = session!.plan.limite_pines + session!.addonPacks * 1000;
    if (!locations.has(pinLocation(lat, lng)) && locations.size >= maxPins) {
      return sendJsonResponse(res, 409, { success: false, error: 'Límite de encuestas alcanzado para este plan.' });
    }

    const campaignTemplates = ensureDefaultTemplateForCampaign(campaignId);
    const activeTemplate = campaignTemplates.find((t) => t.activa) || campaignTemplates[0];

    const newSurvey = {
      id: typeof body.id === 'string' && body.id ? body.id : `pin_${randomBytes(12).toString('hex')}`,
      campaignId,
      plantillaId: body.plantillaId || body.plantilla_id || activeTemplate?.id || null,
      name: (body.name || body.respondent_name || '').trim(),
      cedula: (body.cedula || body.answers?.cedula || '').toString().trim(),
      address: (body.address || body.residential_address || body.direccion || '').trim(),
      lat,
      lng,
      answers: body.answers || {},
      habeasDataAceptado: true,
      surveyorId: session!.id,
      surveyorName: session!.name,
      censusSector: body.censusSector || '',
      departamento: body.departamento || '',
      municipio: body.municipio || '',
      barrio: body.barrio || '',
      questionLabels: body.questionLabels,
      fuente: body.fuente,
      nivelPrecision: body.nivelPrecision,
      locationType: body.locationType,
      candidatoElegido: body.candidatoElegido,
      puntaje: body.puntaje,
      advertencias: body.advertencias,
      direccionNormalizada: body.direccionNormalizada,
      municipioCodigoDane: body.municipioCodigoDane,
      createdAt: body.createdAt || new Date().toISOString(),
    };

    list.unshift(newSurvey);
    saveSurveys(list);

    return sendJsonResponse(res, 201, {
      success: true,
      data: newSurvey,
    });
  }

  // PUT /api/v1/surveys/:id -> Actualizar encuesta en base de datos nube
  const updateSurveyMatch = url.match(/^\/api\/(?:v1\/)?surveys\/([^\/]+)\/?$/);
  if (req.method === 'PUT' && updateSurveyMatch) {
    const surveyId = decodeURIComponent(updateSurveyMatch[1]);
    const body = await parseJsonBody(req);
    const list = readSurveys();
    const idx = list.findIndex((s) => String(s.id) === surveyId && s.campaignId === session!.campana_id);

    if (idx === -1) {
      return sendJsonResponse(res, 404, {
        success: false,
        error: 'Encuesta no encontrada en la base de datos.',
      });
    }

    const existing = list[idx];
    if (!validCoordinates(Number(body.lat ?? existing.lat), Number(body.lng ?? existing.lng))) {
      return sendJsonResponse(res, 400, { success: false, error: 'Ingresa coordenadas válidas de Colombia.' });
    }
    const updated = {
      ...existing,
      ...body,
      id: existing.id,
      campaignId: existing.campaignId,
      lat: Number(body.lat ?? existing.lat),
      lng: Number(body.lng ?? existing.lng),
      surveyorId: existing.surveyorId,
      surveyorName: existing.surveyorName,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    if (body.name) updated.name = body.name.trim();
    if (body.address) updated.address = body.address.trim();
    if (body.cedula !== undefined) updated.cedula = String(body.cedula).trim();
    if (body.censusSector !== undefined) updated.censusSector = body.censusSector;
    if (body.answers) {
      updated.answers = {
        ...existing.answers,
        ...body.answers,
        nombre: updated.name,
        direccion: updated.address,
        ...(updated.cedula ? { cedula: updated.cedula } : {}),
      };
    }

    list[idx] = updated;
    saveSurveys(list);

    return sendJsonResponse(res, 200, {
      success: true,
      data: updated,
      mensaje: 'Encuesta actualizada correctamente en la nube.',
    });
  }

  // DELETE /api/v1/surveys/:id -> Eliminar definitivamente de la base de datos nube
  if (req.method === 'DELETE' && updateSurveyMatch) {
    const surveyId = decodeURIComponent(updateSurveyMatch[1]);
    const list = readSurveys();
    const filtered = list.filter((s) => String(s.id) !== surveyId || s.campaignId !== session!.campana_id);
    if (filtered.length === list.length) {
      return sendJsonResponse(res, 404, { success: false, error: 'Encuesta no encontrada.' });
    }

    saveSurveys(filtered);

    return sendJsonResponse(res, 200, {
      success: true,
      deletedId: surveyId,
      mensaje: 'Encuesta eliminada permanentemente de la base de datos.',
    });
  }

  if (req.method === 'GET' && route === 'geosearch/barrios') {
    const code = parsedUrl.searchParams.get('codigo') || '';
    if (!/^\d{5}$/.test(code)) return sendJsonResponse(res, 400, { error: 'Selecciona un municipio válido.' });
    try {
      const barrios = await fetchMunicipalBarrios(code);
      return sendJsonResponse(res, 200, { codigo: code, barrios });
    } catch {
      return sendJsonResponse(res, 503, { error: 'Catálogo de barrios temporalmente indisponible.' });
    }
  }
  if (req.method === 'POST' && route === 'geosearch/address') {
    if (!getAuthenticatedUser(req.headers)) {
      return sendJsonResponse(res, 401, { error: 'Inicia sesión para consultar una dirección.' });
    }
    const body = await parseJsonBody(req);
    const address = typeof body.address === 'string' ? body.address.trim() : '';
    const barrio = typeof body.barrio === 'string' ? body.barrio.trim() : '';
    const town = findColombianMunicipality(String(body.municipio || ''), String(body.departamento || ''));
    if (!town || !address || address.length > 150 || barrio.length > 100) {
      return sendJsonResponse(res, 400, { error: 'Ingresa una dirección y selecciona su municipio y departamento.' });
    }
    const candidates = await findAddressCandidates(address, barrio, town);
    return sendJsonResponse(res, 200, { candidates });
  }
  if (req.method === 'GET' && route === 'geosearch/reverse') {
    const latitude = parsedUrl.searchParams.get('lat');
    const longitude = parsedUrl.searchParams.get('lon') ?? parsedUrl.searchParams.get('lng');
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!latitude?.trim() || !longitude?.trim() || !validCoordinates(lat, lon)) {
      return sendJsonResponse(res, 400, { success: false, error: 'Ingresa coordenadas válidas de Colombia.' });
    }
    return sendJsonResponse(res, 200, reverseGeocodeLocal(lat, lon));
  }
  if (req.method === 'GET' && route === 'geosearch/suggest') {
    return sendJsonResponse(res, 200, getTerritorialSuggestions(parsedUrl.searchParams.get('q') || ''));
  }
  if (req.method === 'GET' && route === 'geosearch') {
    const result = searchTerritorialLocal(parsedUrl.searchParams.get('q') || '');
    return result
      ? sendJsonResponse(res, 200, result)
      : sendJsonResponse(res, 404, { success: false, error: 'Lugar no encontrado en el catálogo territorial.' });
  }

  next();
}
