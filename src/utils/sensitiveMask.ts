import { FormField, SurveyRecord, SurveyTemplate } from '../types/votality';

/**
 * Enmascara valores de campos marcados con `censurar: true` en la plantilla.
 * Para Cédula de Ciudadanía formatea con puntos y censura los últimos dígitos:
 * Ej: "1075234567" -> "1.075.***.***"
 * Ej: "75123456"   -> "75.***.***"
 */
export function maskSensitiveValue(value: unknown, fieldId?: string): string {
  if (value === undefined || value === null) return '';
  const text = String(value).trim();
  if (!text) return '';

  const normalizedId = (fieldId || '').toLowerCase();
  const digitsOnly = text.replace(/\D/g, '');
  const looksLikeDocument =
    normalizedId.includes('cedula') ||
    normalizedId.includes('documento') ||
    normalizedId.includes('cc') ||
    (digitsOnly.length >= 6 && digitsOnly.length === text.replace(/[.\-\s]/g, '').length);

  if (looksLikeDocument) {
    if (digitsOnly.length <= 4) {
      return '*'.repeat(digitsOnly.length);
    }
    if (digitsOnly.length >= 10) {
      return `${digitsOnly.slice(0, 1)}.${digitsOnly.slice(1, 4)}.***.***`;
    }
    if (digitsOnly.length >= 8) {
      return `${digitsOnly.slice(0, 2)}.***.***`;
    }
    if (digitsOnly.length >= 6) {
      return `${digitsOnly.slice(0, 3)}.***`;
    }
    return `${digitsOnly.slice(0, 2)}***`;
  }

  if (text.length <= 3) {
    return '*'.repeat(text.length);
  }
  return `${text.slice(0, 3)}${'*'.repeat(Math.min(8, Math.max(3, text.length - 3)))}`;
}

/**
 * Determina si un campo específico tiene activada la censura de datos sensibles en el esquema activo.
 * Soporta tanto `censurado: true` (esquema canónico Django/Android) como `censurar: true`.
 */
export function isFieldCensored(fieldId: string, formFields?: FormField[]): boolean {
  if (!fieldId) return false;
  const cleanTarget = fieldId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!formFields || formFields.length === 0) {
    return cleanTarget === 'cedula' || cleanTarget === 'cedulaciudadania';
  }
  const match = formFields.find(
    (f) =>
      f.id === fieldId ||
      f.id.toLowerCase().replace(/[^a-z0-9]/g, '') === cleanTarget ||
      f.label.toLowerCase().replace(/[^a-z0-9]/g, '') === cleanTarget
  );
  return Boolean(match?.censurado ?? match?.censurar);
}

/**
 * Resuelve la estructura `campos` de la plantilla con la que fue capturado un registro,
 * o usa la plantilla activa como respaldo si el registro no trae `plantillaId`.
 */
export function resolveRecordTemplateFields(
  record: SurveyRecord | null | undefined,
  templates?: SurveyTemplate[],
  fallbackFields?: FormField[]
): FormField[] {
  if (record?.plantillaId && templates && templates.length > 0) {
    const matched = templates.find((t) => t.id === record.plantillaId);
    if (matched?.campos && matched.campos.length > 0) {
      return matched.campos;
    }
  }
  return fallbackFields || [];
}

/**
 * Formatea un valor aplicando censura automática si el campo está marcado como sensible.
 */
export function formatDisplayValue(
  value: unknown,
  fieldId: string,
  formFields?: FormField[]
): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    if (isFieldCensored(fieldId, formFields)) {
      return value.map((v) => maskSensitiveValue(v, fieldId)).join(', ');
    }
    return value.join(', ');
  }
  if (typeof value === 'boolean') {
    return value ? 'Sí / Afirmativo' : 'No / Negativo';
  }
  if (isFieldCensored(fieldId, formFields)) {
    return maskSensitiveValue(value, fieldId);
  }
  return String(value);
}
