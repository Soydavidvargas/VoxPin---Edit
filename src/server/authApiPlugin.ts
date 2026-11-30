import type { Plugin, ViteDevServer } from 'vite';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';

dotenv.config();

const DATA_DIR = path.resolve(process.cwd(), 'backend', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SURVEYS_FILE = path.join(DATA_DIR, 'surveys.json');
const TEMPLATES_FILE = path.join(DATA_DIR, 'plantillas.json');
const OTP_FILE = path.join(DATA_DIR, 'otp_codes.json');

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

function readUsers(): StoredUser[] {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    const data = fs.readFileSync(USERS_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('[AUTH API] Error al leer users.json:', err);
    return [];
  }
}

function saveUsers(users: StoredUser[]): void {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
  } catch (err) {
    console.error('[AUTH API] Error al escribir users.json:', err);
  }
}

function readSurveys(): any[] {
  try {
    if (!fs.existsSync(SURVEYS_FILE)) return [];
    const data = fs.readFileSync(SURVEYS_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('[AUTH API] Error al leer surveys.json:', err);
    return [];
  }
}

function saveSurveys(surveys: any[]): void {
  try {
    fs.writeFileSync(SURVEYS_FILE, JSON.stringify(surveys, null, 2), 'utf-8');
  } catch (err) {
    console.error('[AUTH API] Error al guardar surveys.json:', err);
  }
}

function readTemplates(): any[] {
  try {
    if (!fs.existsSync(TEMPLATES_FILE)) return [];
    const data = fs.readFileSync(TEMPLATES_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('[AUTH API] Error al leer plantillas.json:', err);
    return [];
  }
}

function saveTemplates(templates: any[]): void {
  try {
    fs.writeFileSync(TEMPLATES_FILE, JSON.stringify(templates, null, 2), 'utf-8');
  } catch (err) {
    console.error('[AUTH API] Error al guardar plantillas.json:', err);
  }
}

interface StoredOtp {
  code: string;
  email: string;
  expiresAt: number;
  verified: boolean;
}

function readOtps(): Record<string, StoredOtp> {
  try {
    if (!fs.existsSync(OTP_FILE)) return {};
    const data = fs.readFileSync(OTP_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('[AUTH API] Error al leer otp_codes.json:', err);
    return {};
  }
}

function saveOtps(otps: Record<string, StoredOtp>): void {
  try {
    fs.writeFileSync(OTP_FILE, JSON.stringify(otps, null, 2), 'utf-8');
  } catch (err) {
    console.error('[AUTH API] Error al guardar otp_codes.json:', err);
  }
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

async function parseJsonBody(req: any): Promise<any> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk: any) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJsonResponse(res: any, statusCode: number, data: any) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

export function authApiPlugin(): Plugin {
  return {
    name: 'votality-auth-api-plugin',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] || '';

        // 1. REGISTRO DE USUARIOS (SOLO ADMINISTRADOR / DIRECTOR EN WEB)
        if (req.method === 'POST' && (url === '/api/v1/auth/registro/' || url === '/api/auth/registro/')) {
          const body = await parseJsonBody(req);
          const email = (body.email || '').trim().toLowerCase();
          const nombre = (body.nombre || body.name || '').trim();
          const password = (body.password || '').trim();
          const tipoPlan = (body.tipo_plan || body.planTier || 'FREE').toUpperCase();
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

          const esCampana = ['COMUNAL', 'MUNICIPAL', 'DEPARTAMENTAL', 'PREMIUM'].includes(tipoPlan);
          const rol = esCampana ? 'ADMIN_CAMPANA' : 'USUARIO_FREE';
          const planFinal = esCampana ? tipoPlan : 'FREE';

          const planObj = {
            codigo: planFinal,
            nombre:
              planFinal === 'FREE'
                ? 'Plan Gratuito / Básico'
                : planFinal === 'PREMIUM'
                ? 'Plan Premium'
                : `Campaña ${planFinal}`,
            limite_encuestadores:
              planFinal === 'FREE'
                ? 0
                : planFinal === 'PREMIUM'
                ? 30
                : planFinal === 'MUNICIPAL'
                ? 50
                : planFinal === 'DEPARTAMENTAL'
                ? 200
                : 15,
            limite_pines:
              planFinal === 'FREE'
                ? 100
                : planFinal === 'PREMIUM'
                ? 1000
                : planFinal === 'MUNICIPAL'
                ? 50000
                : planFinal === 'DEPARTAMENTAL'
                ? 250000
                : 10000,
          };

          const campanaId = `camp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          const newUser: StoredUser = {
            id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: nombre || email.split('@')[0],
            email: email,
            password: password,
            phone: telefono,
            role: rol,
            planTier: planFinal,
            plan: planObj,
            campana_id: campanaId,
            createdAt: new Date().toISOString(),
          };

          users.push(newUser);
          saveUsers(users);
          ensureDefaultTemplateForCampaign(campanaId);

          return sendJsonResponse(res, 201, {
            success: true,
            token: `tok_live_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
            mensaje: `Registro exitoso para ${newUser.name}.`,
            usuario: {
              id: newUser.id,
              nombre_completo: newUser.name,
              email: newUser.email,
              rol: newUser.role,
              plan: newUser.plan,
              campana_id: newUser.campana_id,
            },
            user: {
              id: newUser.id,
              name: newUser.name,
              email: newUser.email,
              phone: newUser.phone,
              role: newUser.role,
              planTier: newUser.planTier,
              plan: newUser.plan,
              campana_id: newUser.campana_id,
            },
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

          if (!user) {
            return sendJsonResponse(res, 404, {
              success: false,
              error: 'No existe una cuenta registrada con este correo electrónico. Por favor regístrate primero.',
            });
          }

          if (user.password && user.password !== password) {
            return sendJsonResponse(res, 401, {
              success: false,
              error: 'Contraseña incorrecta. Por favor verifica tus credenciales.',
            });
          }

          if (clientPlatform === 'web' && (user.role || '').toUpperCase() === 'ENCUESTADOR') {
            return sendJsonResponse(res, 403, {
              success: false,
              error:
                'Acceso restringido en Web: los Encuestadores de campo deben operar exclusivamente desde la aplicación móvil Android de Votality.',
            });
          }

          // Garantizar que toda cuenta administradora tenga un campana_id asignado para la API de mapa único
          const effectiveCampanaId = user.campana_id || `camp_${user.id}`;
          if (!user.campana_id) {
            user.campana_id = effectiveCampanaId;
            saveUsers(users);
          }

          return sendJsonResponse(res, 200, {
            success: true,
            token: `tok_live_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
            usuario: {
              id: user.id,
              nombre_completo: user.name,
              email: user.email,
              rol: user.role,
              plan: user.plan,
              campana_id: effectiveCampanaId,
            },
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              phone: user.phone,
              role: user.role,
              planTier: user.planTier,
              plan: user.plan,
              campana_id: effectiveCampanaId,
            },
          });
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

          const mensajeExito =
            'Si el correo está registrado, recibirás un código de recuperación de 6 dígitos en breve.';

          const users = readUsers();
          const user = users.find((u) => u.email.toLowerCase() === email);

          // Generar código numérico de 6 dígitos
          const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

          const otps = readOtps();
          otps[email] = {
            code: otpCode,
            email,
            expiresAt: Date.now() + 15 * 60 * 1000,
            verified: false,
          };
          saveOtps(otps);

          console.log(`[SMTP OTP] Código generado para ${email}: ${otpCode}`);

          const smtpUser =
            process.env.EMAIL_HOST_USER ||
            process.env.SMTP_USER ||
            'votalitynotify@gmail.com';
          const smtpPass =
            process.env.EMAIL_HOST_PASSWORD ||
            process.env.SMTP_PASS ||
            '';
          const smtpFrom =
            process.env.DEFAULT_FROM_EMAIL ||
            process.env.SMTP_FROM ||
            'Votality <votalitynotify@gmail.com>';

          const rawClientOrigin = (
            (req.headers['origin'] as string) ||
            (req.headers['referer'] as string) ||
            'http://localhost:3000'
          );
          const clientOrigin = (process.env.FRONTEND_URL || rawClientOrigin.replace(/\/$/, '').split('?')[0].split('#')[0] || 'http://localhost:5173');
          const directLink = `${clientOrigin}/?reset=1&email=${encodeURIComponent(email)}&codigo=${otpCode}`;

          const asunto = `Código de recuperación: ${otpCode} - Votality`;
          const cuerpo = `Hola ${user?.name || 'Usuario'},\n\nTu código de recuperación de 6 dígitos para Votality es: ${otpCode}\n\nTambién puedes restablecer tu contraseña directamente ingresando en el siguiente enlace:\n${directLink}\n\nTiene una vigencia de 15 minutos.\n\nEquipo Votality SIG`;

          const htmlContent = `
            <!DOCTYPE html>
            <html>
            <head>
              <meta charset="utf-8">
              <title>Recuperación de Contraseña - Votality</title>
            </head>
            <body style="background-color: #000000; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 40px 20px;">
              <div style="max-width: 520px; margin: 0 auto; background-color: #0a0a0a; border: 1px solid #262626; border-radius: 8px; padding: 32px;">
                <div style="border-bottom: 1px solid #262626; padding-bottom: 20px; margin-bottom: 24px;">
                  <h1 style="color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin: 0; text-transform: uppercase;">VOTALITY</h1>
                  <p style="color: #737373; font-size: 11px; margin: 4px 0 0 0; text-transform: uppercase; letter-spacing: 1.5px;">Sistema de Inteligencia Electoral & Geoespacial</p>
                </div>
                <p style="color: #d4d4d4; font-size: 14px; line-height: 22px; margin: 0 0 20px 0;">
                  Hola <strong>${user?.name || 'Usuario'}</strong>, has solicitado restablecer tu contraseña en Votality (Admin Cloud).
                </p>
                <p style="color: #d4d4d4; font-size: 14px; line-height: 22px; margin: 0 0 20px 0;">
                  Tu código de seguridad de 6 dígitos es:
                </p>
                <div style="background-color: #000000; border: 1px solid #404040; border-radius: 6px; padding: 20px; text-align: center; margin-bottom: 24px;">
                  <span style="font-family: monospace; font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #00FF85; display: inline-block;">
                    ${otpCode}
                  </span>
                </div>
                <div style="text-align: center; margin-bottom: 24px;">
                  <a href="${directLink}" style="background: #10b981; color: #000; font-weight: bold; padding: 12px 24px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 14px; letter-spacing: 0.5px;">
                    CAMBIAR MI CONTRASEÑA AHORA
                  </a>
                </div>
                <p style="color: #a3a3a3; font-size: 12px; line-height: 18px; margin: 0 0 16px 0;">
                  • Este código es de un solo uso y expirará en <strong>15 minutos</strong>.<br/>
                  • Si no realizaste esta solicitud, puedes ignorar este correo de manera segura.
                </p>
                <div style="border-top: 1px solid #262626; padding-top: 20px; margin-top: 24px; text-align: center;">
                  <span style="font-size: 10px; color: #525252; font-family: monospace;">VOTALITY // PROTECCIÓN DE ACCESO SSL</span>
                </div>
              </div>
            </body>
            </html>
          `;

          try {
            const transporter = nodemailer.createTransport({
              host: process.env.SMTP_HOST || 'smtp.gmail.com',
              port: Number(process.env.SMTP_PORT || 587),
              secure: process.env.SMTP_SECURE === 'true',
              auth: {
                user: smtpUser,
                pass: smtpPass,
              },
            });

            await transporter.sendMail({
              from: smtpFrom,
              to: email,
              subject: asunto,
              text: cuerpo,
              html: htmlContent,
            });

            console.log(`[SMTP SUCCESS] Correo de recuperación enviado a ${email} vía ${smtpUser}`);
          } catch (mailErr: any) {
            console.error('[SMTP ERROR] Error enviando correo vía nodemailer:', mailErr?.message || mailErr);
          }

          return sendJsonResponse(res, 200, {
            success: true,
            message: 'Código enviado',
            detail: mensajeExito,
            mensaje: mensajeExito,
            email,
            expira_en_minutos: 15,
            correo_enviado: true,
          });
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

          const otps = readOtps();
          const record = otps[email];

          if (!record) {
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'No hay ninguna solicitud de recuperación activa para este correo. Solicita un nuevo código.',
            });
          }

          if (Date.now() > record.expiresAt) {
            delete otps[email];
            saveOtps(otps);
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'El código ha expirado (validez de 15 minutos). Por favor solicita uno nuevo.',
            });
          }

          if (record.code !== codigo) {
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'El código ingresado es incorrecto. Verifica el código recibido en tu correo.',
            });
          }

          record.verified = true;
          saveOtps(otps);

          return sendJsonResponse(res, 200, {
            success: true,
            mensaje: 'Código verificado correctamente. Ahora puedes definir tu nueva contraseña.',
          });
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
          const record = otps[email];

          if (!record || record.code !== codigo) {
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'El código es inválido o no corresponde a esta cuenta. Solicita un nuevo código.',
            });
          }

          const users = readUsers();
          const userIdx = users.findIndex((u) => u.email.toLowerCase() === email);

          if (userIdx !== -1) {
            users[userIdx].password = nuevaClave;
            saveUsers(users);
          }

          delete otps[email];
          saveOtps(otps);

          return sendJsonResponse(res, 200, {
            success: true,
            message: 'Contraseña actualizada exitosamente',
            mensaje: 'Tu contraseña ha sido restablecida exitosamente. Ya puedes iniciar sesión con tu nueva contraseña.',
          });
        }

        // 2.2 ASCENSO DE SUSCRIPCIÓN (PLAN FREE -> CAMPAÑA DE PAGO / PREMIUM)
        if (req.method === 'POST' && (url === '/api/v1/campana/upgrade/' || url === '/api/campana/upgrade/')) {
          const body = await parseJsonBody(req);
          const email = (body.email || '').trim().toLowerCase();
          const tipoPlan = (body.tipo_plan || body.plan || 'COMUNAL').toUpperCase();

          const users = readUsers();
          const userIdx = users.findIndex((u) => u.email.toLowerCase() === email);

          if (userIdx === -1) {
            return sendJsonResponse(res, 404, {
              success: false,
              error: 'Usuario no encontrado para ascender de plan.',
            });
          }

          const planCode = ['PREMIUM', 'COMUNAL', 'MUNICIPAL', 'DEPARTAMENTAL'].includes(tipoPlan) ? tipoPlan : 'COMUNAL';
          const planSpecs: Record<string, any> = {
            PREMIUM: {
              codigo: 'PREMIUM',
              nombre: 'Plan Premium',
              limite_encuestadores: 30,
              limite_pines: 1000,
            },
            COMUNAL: {
              codigo: 'COMUNAL',
              nombre: 'Campaña Comunal',
              limite_encuestadores: 15,
              limite_pines: 10000,
            },
            MUNICIPAL: {
              codigo: 'MUNICIPAL',
              nombre: 'Campaña Municipal',
              limite_encuestadores: 50,
              limite_pines: 50000,
            },
            DEPARTAMENTAL: {
              codigo: 'DEPARTAMENTAL',
              nombre: 'Campaña Departamental',
              limite_encuestadores: 200,
              limite_pines: 250000,
            },
          };

          const planObj = planSpecs[planCode];
          users[userIdx].role = 'ADMIN_CAMPANA';
          users[userIdx].planTier = planCode;
          users[userIdx].plan = planObj;
          users[userIdx].campana_id = users[userIdx].campana_id || `camp_${users[userIdx].id}`;
          saveUsers(users);

          return sendJsonResponse(res, 200, {
            success: true,
            mensaje: `Suscripción ascendida exitosamente a ${planObj.nombre}. Pines históricos conservados y parámetros operativos listos.`,
            usuario: {
              id: users[userIdx].id,
              nombre_completo: users[userIdx].name,
              email: users[userIdx].email,
              rol: 'ADMIN_CAMPANA',
              plan: planObj,
              campana_id: users[userIdx].campana_id,
            },
            user: {
              id: users[userIdx].id,
              name: users[userIdx].name,
              email: users[userIdx].email,
              phone: users[userIdx].phone,
              role: 'ADMIN_CAMPANA',
              planTier: planCode,
              plan: planObj,
              campana_id: users[userIdx].campana_id,
            },
          });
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
          const parsedUrl = new URL(req.url || '', 'http://localhost');
          const campanaId =
            parsedUrl.searchParams.get('campana_id') ||
            parsedUrl.searchParams.get('campaignId') ||
            (req.headers['x-campaign-id'] as string) ||
            'camp_master_departamental';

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
          const parsedUrl = new URL(req.url || '', 'http://localhost');
          const campanaId =
            parsedUrl.searchParams.get('campana_id') ||
            parsedUrl.searchParams.get('campaignId') ||
            (req.headers['x-campaign-id'] as string) ||
            'camp_master_departamental';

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
          const campanaId =
            body.campanaId ||
            body.campana_id ||
            (req.headers['x-campaign-id'] as string) ||
            'camp_master_departamental';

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
          let idx = tplId ? all.findIndex((t) => String(t.id) === String(tplId)) : -1;

          const campanaId =
            body.campanaId ||
            body.campana_id ||
            (req.headers['x-campaign-id'] as string) ||
            (idx !== -1 ? (all[idx].campanaId || all[idx].campana_id) : 'camp_master_departamental');

          if (idx === -1) {
            idx = all.findIndex((t) => (t.campanaId || t.campana_id) === campanaId && t.activa);
          }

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
          const target = all.find((t) => String(t.id) === String(tplId));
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

          const remaining = all.filter((t) => String(t.id) !== String(tplId));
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
          const batch = Array.isArray(body.encuestas || body.surveys) ? (body.encuestas || body.surveys) : [];
          const campanaId =
            body.campana_id ||
            body.campaignId ||
            (req.headers['x-campaign-id'] as string) ||
            '';

          if (!campanaId) {
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'campana_id es obligatorio para sincronizar lotes desde campo.',
            });
          }

          const list = readSurveys();
          const campaignTemplates = ensureDefaultTemplateForCampaign(campanaId);
          const activeTemplate = campaignTemplates.find((t) => t.activa) || campaignTemplates[0];
          const inserted: any[] = [];
          const rejected: any[] = [];

          for (const item of batch) {
            if (!item.habeasDataAceptado && !item.habeas_data_aceptado) {
              rejected.push({
                id: item.id || null,
                error: 'Autorización Habeas Data (Ley 1581 de 2012) obligatoria.',
              });
              continue;
            }
            const newSurvey = {
              id: item.id || `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
              campaignId: campanaId,
              plantillaId: item.plantillaId || item.plantilla_id || activeTemplate?.id || null,
              name: (item.name || item.nombre_completo || '').trim(),
              cedula: (item.cedula || item.answers?.cedula || '').toString().trim(),
              address: (item.address || item.direccion || '').trim(),
              lat: typeof item.lat === 'number' ? item.lat : parseFloat(item.lat || 0),
              lng: typeof item.lng === 'number' ? item.lng : parseFloat(item.lng || 0),
              answers: {
                ...(item.answers || {}),
                cedula: (item.cedula || item.answers?.cedula || '').toString().trim(),
              },
              habeasDataAceptado: true,
              surveyorId: item.surveyorId || 'mobile-field',
              surveyorName: item.surveyorName || 'Encuestador Android',
              censusSector: item.censusSector || '',
              departamento: item.departamento || '',
              municipio: item.municipio || '',
              barrio: item.barrio || '',
              createdAt: item.createdAt || new Date().toISOString(),
            };
            list.unshift(newSurvey);
            inserted.push(newSurvey);
          }

          saveSurveys(list);
          return sendJsonResponse(res, 201, {
            success: true,
            sincronizados: inserted.length,
            rechazados: rejected.length,
            rechazos: rejected,
            results: inserted,
          });
        }

        // GET /api/v1/surveys/?campana_id=... -> Listar pines vinculados exclusivamente a campana_id
        if (req.method === 'GET' && (url.startsWith('/api/v1/surveys') || url.startsWith('/api/surveys'))) {
          const list = readSurveys();
          const parsedUrl = new URL(req.url || '', 'http://localhost');
          const campaignFilter =
            parsedUrl.searchParams.get('campana_id') ||
            parsedUrl.searchParams.get('campaignId') ||
            (req.headers['x-campaign-id'] as string);

          const filtered = campaignFilter
            ? list.filter((s) => s.campaignId === campaignFilter)
            : [];

          return sendJsonResponse(res, 200, {
            success: true,
            campana_id: campaignFilter || null,
            total: filtered.length,
            results: filtered,
          });
        }

        // POST /api/v1/surveys/ -> Crear encuesta vinculada a campana_id
        if (req.method === 'POST' && (url.startsWith('/api/v1/surveys') || url.startsWith('/api/surveys'))) {
          const body = await parseJsonBody(req);
          const list = readSurveys();
          const campaignId =
            body.campana_id ||
            body.campaignId ||
            (req.headers['x-campaign-id'] as string) ||
            '';

          if (!campaignId) {
            return sendJsonResponse(res, 400, {
              success: false,
              error: 'campana_id es obligatorio para registrar un pin.',
            });
          }

          const campaignTemplates = ensureDefaultTemplateForCampaign(campaignId);
          const activeTemplate = campaignTemplates.find((t) => t.activa) || campaignTemplates[0];

          const newSurvey = {
            id: body.id || `pin-${Date.now().toString(36)}`,
            campaignId,
            plantillaId: body.plantillaId || body.plantilla_id || activeTemplate?.id || null,
            name: (body.name || body.respondent_name || '').trim(),
            cedula: (body.cedula || body.answers?.cedula || '').toString().trim(),
            address: (body.address || body.residential_address || body.direccion || '').trim(),
            lat: typeof body.lat === 'number' ? body.lat : typeof body.latitude === 'number' ? body.latitude : parseFloat(body.lat || body.latitude || 0),
            lng: typeof body.lng === 'number' ? body.lng : typeof body.longitude === 'number' ? body.longitude : parseFloat(body.lng || body.longitude || 0),
            answers: body.answers || {},
            habeasDataAceptado: Boolean(body.habeasDataAceptado ?? body.habeas_data_aceptado ?? true),
            surveyorId: body.surveyorId || 'admin-cloud',
            surveyorName: body.surveyorName || 'Administrador',
            censusSector: body.censusSector || '',
            departamento: body.departamento || '',
            municipio: body.municipio || '',
            barrio: body.barrio || '',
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
          const surveyId = updateSurveyMatch[1];
          const body = await parseJsonBody(req);
          const list = readSurveys();
          const idx = list.findIndex((s) => String(s.id) === String(surveyId));

          if (idx === -1) {
            return sendJsonResponse(res, 404, {
              success: false,
              error: 'Encuesta no encontrada en la base de datos.',
            });
          }

          const existing = list[idx];
          const updated = {
            ...existing,
            ...body,
            id: existing.id,
            campaignId: existing.campaignId,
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
          const surveyId = updateSurveyMatch[1];
          const list = readSurveys();
          const filtered = list.filter((s) => String(s.id) !== String(surveyId));

          saveSurveys(filtered);

          return sendJsonResponse(res, 200, {
            success: true,
            deletedId: surveyId,
            mensaje: 'Encuesta eliminada permanentemente de la base de datos.',
          });
        }

        // GEOLOCALIZACIÓN INVERSA (Fallback inmediato sin dependencia de backend Django)
        if (req.method === 'GET' && url.includes('/geosearch/reverse')) {
          const parsedUrl = new URL(req.url || '', 'http://localhost');
          const lat = parseFloat(parsedUrl.searchParams.get('lat') || '4.6097');
          const lon = parseFloat(parsedUrl.searchParams.get('lon') || '-74.0817');

          return sendJsonResponse(res, 200, {
            success: true,
            direccion: `Coordenadas [${lat.toFixed(4)}, ${lon.toFixed(4)}]`,
            barrio: 'Sector Catastral Referenciado',
            municipio: 'Bogotá',
            departamento: 'Bogotá D.C.',
            contexto: 'Bogotá, Colombia',
            lat,
            lon,
          });
        }

        next();
      });
    },
  };
}
