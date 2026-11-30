export interface InvitacionItem {
  id: string;
  token: string;
  enlace: string;
  url_invitacion?: string;
  creada_el: string;
  usada: boolean;
  estado: string;
  nombre_encuestador?: string | null;
  usada_el?: string | null;
}

export interface EntrevistadorActivo {
  id: string;
  nombre_completo: string;
  email?: string;
  telefono?: string;
  totalSurveys?: number;
}

export interface EnlaceEnEspera {
  id: string;
  token: string;
  url_invitacion: string;
  enlace?: string;
  creada_el?: string;
  estado?: string;
}

export interface EquipoCampanaResponse {
  activos: EntrevistadorActivo[];
  en_espera: EnlaceEnEspera[];
  limite_cupos?: number;
  tipo_plan?: string;
}

export const obtenerBaseOriginParaCompartir = (): string => {
  if (typeof window === 'undefined') return '';
  const localAddress = import.meta.env.VITE_LOCAL_IP?.trim();
  if (localAddress && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return (localAddress.includes('://') ? localAddress : window.location.protocol + '//' + localAddress).replace(/\/+$/, '');
  }
  return window.location.origin;
};

function authorization(token?: string): Record<string, string> {
  return token ? { Authorization: 'Token ' + token } : {};
}

async function jsonOrError(response: Response, message: string) {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || result?.mensaje || message);
  return result;
}

export async function generarInvitacion(campanaId?: string, token?: string): Promise<InvitacionItem> {
  const response = await fetch('/api/v1/campana/invitar/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authorization(token) },
    body: JSON.stringify({ campana_id: campanaId }),
  });
  return jsonOrError(response, 'No se pudo crear el enlace de invitación.');
}

export async function obtenerEquipoCampana(campanaId?: string, token?: string): Promise<EquipoCampanaResponse> {
  const path = campanaId ? '/api/v1/campana/' + encodeURIComponent(campanaId) + '/entrevistadores/' : '/api/v1/campana/entrevistadores/';
  const response = await fetch(path, { headers: authorization(token), cache: 'no-store' });
  return jsonOrError(response, 'No se pudo cargar el equipo de campaña.');
}

export async function eliminarEntrevistadorCampana(id: string, token?: string): Promise<boolean> {
  const response = await fetch('/api/v1/campana/entrevistador/' + encodeURIComponent(id) + '/', {
    method: 'DELETE',
    headers: authorization(token),
  });
  await jsonOrError(response, 'No se pudo desvincular al integrante.');
  return true;
}

export async function verificarInvitacion(token: string): Promise<{
  valido: boolean;
  mensaje?: string;
  usada?: boolean;
  campana?: { id?: string; nombre: string; tipo_plan: string };
}> {
  const response = await fetch('/api/v1/invitacion/verificar/' + encodeURIComponent(token) + '/');
  if (response.status === 404 || response.status === 410) {
    return { valido: false, mensaje: 'La invitación ya no está disponible.' };
  }
  return jsonOrError(response, 'No se pudo validar la invitación.');
}

export async function completarInvitacion(token: string, nombre: string, telefono?: string): Promise<{
  success: boolean;
  mensaje: string;
  encuestador?: {
    id: string;
    name: string;
    username: string;
    sessionToken: string;
    role: string;
    campaignId?: string;
    campaignName?: string;
  };
  proyecto?: { id?: string; nombre: string; director: string };
}> {
  const response = await fetch('/api/v1/campana/unirse/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, nombre_completo: nombre, nombre, telefono }),
  });
  if (response.status === 404 || response.status === 410) {
    return { success: false, mensaje: 'La invitación ya no está disponible.' };
  }
  return jsonOrError(response, 'No se pudo aceptar la invitación.');
}

