export type UserRole = 'admin' | 'free' | 'encuestador';

export type AdminPlanTier = 'comunal' | 'municipal' | 'departamental' | 'premium';

export interface PlanLimits {
  tier: AdminPlanTier | 'free';
  name: string;
  maxInterviewers: number;
  maxPins: number; // 100 for Free, 1000 for Premium, etc.
  allowStatistics: boolean;
  allowInterviewerManagement: boolean;
  hasAds: boolean;
}

export const PLAN_CONFIGS: Record<AdminPlanTier | 'free', PlanLimits> = {
  free: {
    tier: 'free',
    name: 'Plan Básico (Free)',
    maxInterviewers: 0,
    maxPins: 100,
    allowStatistics: true, // Estadísticas básicas con censura de métricas avanzadas
    allowInterviewerManagement: false,
    hasAds: true,
  },
  premium: {
    tier: 'premium',
    name: 'Plan Premium',
    maxInterviewers: 30,
    maxPins: 1000,
    allowStatistics: true,
    allowInterviewerManagement: true,
    hasAds: false,
  },
  comunal: {
    tier: 'comunal',
    name: 'Campaña Comunal',
    maxInterviewers: 15,
    maxPins: 10000,
    allowStatistics: true,
    allowInterviewerManagement: true,
    hasAds: false,
  },
  municipal: {
    tier: 'municipal',
    name: 'Campaña Municipal',
    maxInterviewers: 50,
    maxPins: 50000,
    allowStatistics: true,
    allowInterviewerManagement: true,
    hasAds: false,
  },
  departamental: {
    tier: 'departamental',
    name: 'Campaña Departamental',
    maxInterviewers: 200,
    maxPins: 250000,
    allowStatistics: true,
    allowInterviewerManagement: true,
    hasAds: false,
  },
};

export interface Interviewer {
  id: string;
  name: string;
  email: string;
  phone: string;
  registeredAt: string;
  sessionToken: string;
  isActive: boolean;
  totalSurveys: number;
}

export interface FormField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'radio' | 'checkbox' | 'boolean';
  tipo?: 'text' | 'number' | 'date' | 'select' | 'radio' | 'checkbox' | 'boolean';
  options?: string[];
  opciones?: string[];
  required: boolean;
  obligatorio?: boolean;
  isDefault?: boolean; // 'Nombre', 'Cédula de Ciudadanía' y 'Dirección' son nativos
  nativo?: boolean;
  censurar?: boolean; // Interruptor "Censurar dato sensible" (ej: 1.075.***.***)
  censurado?: boolean;
}

export interface HabeasDataConfig {
  activo: boolean;
  titulo: string;
  textoLegal: string;
  requeridoEnMovil: boolean;
}

export interface SurveyTemplate {
  id: string;
  campanaId: string;
  campana_id?: string;
  nombre: string;
  responsabilidades: string; // Quién recolecta, finalidad del dato y nivel de acceso
  campos: FormField[];
  clausula_habeas_data?: string;
  habeasData: HabeasDataConfig;
  activa: boolean;
  updatedAt: string;
}

export interface RespondentRecord {
  id: string;
  name: string;
  cedula?: string;
  surveyorId: string;
  surveyorName: string;
  createdAt: string;
  answers: Record<string, string | number | boolean | string[]>;
  questionLabels?: Record<string, string>;
  habeasDataAceptado?: boolean;
}

export interface SurveyRecord {
  id: string;
  campaignId: string;
  plantillaId?: string | null;
  name: string;
  cedula?: string;
  address: string;
  lat: number;
  lng: number;
  answers: Record<string, string | number | boolean | string[]>;
  habeasDataAceptado?: boolean;
  surveyorId: string;
  surveyorName: string;
  createdAt: string;
  censusSector: string;
  questionLabels?: Record<string, string>;
  respondents?: RespondentRecord[];

  // Campos de georreferenciación de alta precisión y auditoría SIG
  fuente?: 'gps' | 'direccion' | 'ajuste_manual' | 'barrio' | 'municipio';
  nivelPrecision?: 'EXACTA' | 'APROXIMADA' | 'SOLO_MUNICIPIO';
  locationType?: 'ROOFTOP' | 'RANGE_INTERPOLATED' | 'GEOMETRIC_CENTER' | 'APPROXIMATE';
  candidatoElegido?: string;
  puntaje?: number;
  advertencias?: string[];
  direccionNormalizada?: string;
  barrio?: string;
  municipioCodigoDane?: string;
  departamento?: string;
  municipio?: string;
  auditTrail?: Array<{
    fecha: string;
    corregidoPor: string;
    ubicacionAnterior: { lat: number; lng: number };
    ubicacionNueva: { lat: number; lng: number };
    motivo: string;
  }>;
}

export interface SearchLocationTarget {
  lat: number;
  lng: number;
  label: string;
  bbox?: [[number, number], [number, number]] | [number, number, number, number];
  zoomLevel: number;
  type: 'address' | 'municipality' | 'department' | 'localidad' | 'comuna' | 'barrio';
}

export interface CensusSectorData {
  id: string;
  name: string;
  code: string;
  department: string;
  municipality: string;
  totalPopulation: number;
  sampleGoal: number;
  center: [number, number]; // [lat, lng]
}

