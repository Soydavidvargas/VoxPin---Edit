import { PLAN_CONFIGS } from '../types/votality';

export const PREMIUM_PRICE = '$350.000 COP';
export const PREMIUM_DATA_POLICY =
  'Si tu suscripción vence, tus datos se guardan durante 3 meses. Antes de borrarlos, recibirás una copia en PDF y Excel por correo.';
export const CAMPAIGN_DATA_POLICY =
  '15 días antes del fin de la licencia se borran los datos de la campaña. Antes del borrado, recibirás una copia en PDF y Excel por correo.';

export interface CampaignPlanTier {
  id: string;
  codigo: 'COMUNAL' | 'MUNICIPAL' | 'DEPARTAMENTAL';
  nombre: string;
  nivel: string;
  precio: string;
  limiteEncuestadores: number;
  limitePines: number;
}

export const CAMPAIGN_PLAN_TIERS: CampaignPlanTier[] = [
  {
    id: 'plan-comunal',
    codigo: 'COMUNAL',
    nombre: 'Plan Campaña Comunal',
    nivel: 'Para comunas y corregimientos',
    precio: '$3.500.000 COP',
    limiteEncuestadores: PLAN_CONFIGS.comunal.maxInterviewers,
    limitePines: PLAN_CONFIGS.comunal.maxPins,
  },
  {
    id: 'plan-municipal',
    codigo: 'MUNICIPAL',
    nombre: 'Plan Campaña Municipal',
    nivel: 'Para alcaldías y concejos municipales',
    precio: '$9.500.000 COP',
    limiteEncuestadores: PLAN_CONFIGS.municipal.maxInterviewers,
    limitePines: PLAN_CONFIGS.municipal.maxPins,
  },
  {
    id: 'plan-departamental',
    codigo: 'DEPARTAMENTAL',
    nombre: 'Plan Campaña Departamental',
    nivel: 'Para gobernaciones y asambleas',
    precio: '$18.000.000 COP',
    limiteEncuestadores: PLAN_CONFIGS.departamental.maxInterviewers,
    limitePines: PLAN_CONFIGS.departamental.maxPins,
  },
];
