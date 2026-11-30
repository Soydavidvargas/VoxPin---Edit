import { Link } from 'react-router-dom';
import { PlanCard } from '../ui/PlanCard';
import { useSkeleton } from '../../context/SkeletonContext';
import { Skeleton } from '../ui/Skeleton';
import { CAMPAIGN_PLAN_TIERS, PREMIUM_DATA_POLICY, PREMIUM_PRICE } from '../../data/planCatalog';
import { PLAN_CONFIGS } from '../../types/votality';

interface PlansSectionProps {
  onSelectBasicPlan?: () => void;
  onOpenCampaignModal?: () => void;
  onOpenLogin?: () => void;
  onSelectPremiumPlan?: () => void;
}

export function PlansSection({
  onSelectBasicPlan, onOpenCampaignModal, onOpenLogin, onSelectPremiumPlan,
}: PlansSectionProps) {
  const { isSkeleton } = useSkeleton();
  const premium = PLAN_CONFIGS.premium;
  const startingPrice = CAMPAIGN_PLAN_TIERS[0].precio;

  return (
    <section id="seccion-planes" aria-labelledby="plans-heading" className="relative border-b border-neutral-800 py-14 font-sans sm:py-20">
      <div id="planes" className="absolute -top-16" />
      <div id="pricing" className="absolute -top-16" />
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <h2 id="plans-heading" className="mb-6 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Planes y precios
        </h2>

        {isSkeleton ? (
          <div className="grid gap-4 sm:grid-cols-2" aria-busy="true" aria-label="Cargando planes">
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-56 w-full rounded-xl" />)}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <PlanCard
                title="Básico"
                price="Gratis"
                description="Para hacer encuestas por tu cuenta."
                features={[`Hasta ${PLAN_CONFIGS.free.maxPins} lugares en el mapa`, 'Estadísticas básicas', 'Con anuncios']}
                actionLabel={onSelectBasicPlan && 'Empezar gratis'}
                onAction={onSelectBasicPlan}
              />
              <PlanCard
                title="Premium"
                price={PREMIUM_PRICE}
                period="al mes"
                description="Para encuestar en equipo. Renueva cuando lo necesites."
                features={[
                  `Hasta ${premium.maxInterviewers} encuestadores y ${premium.maxPins.toLocaleString('es-CO')} lugares`,
                  'Preguntas personalizadas sin límite',
                  'Estadísticas y descarga en PDF y Excel',
                  'Sin anuncios',
                ]}
                actionLabel="Elegir Premium"
                onAction={onSelectPremiumPlan ?? (() => { window.location.href = '/pago?plan=premium&rol=director_campana'; })}
                premium
              />
              <PlanCard
                title="Licencias de campaña"
                price={`Desde ${startingPrice}`}
                period="por 6 meses"
                description="Un solo pago para tu campaña."
                features={['Comunal, municipal o departamental', 'Estadísticas en tiempo real', 'Sin anuncios']}
                actionLabel={onOpenCampaignModal && 'Comparar licencias'}
                onAction={onOpenCampaignModal}
              />
              <PlanCard
                title="Empresarial e institucional"
                description="Próximamente. Plan a medida para empresas y entidades."
                features={[]}
              />
            </div>

            <div className="mt-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <details className="max-w-xl text-sm text-neutral-300">
                <summary className="min-h-11 w-fit cursor-pointer rounded-sm py-3 font-medium text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400">
                  ¿Qué pasa si vence Premium?
                </summary>
                <p className="text-pretty pb-2 leading-relaxed">{PREMIUM_DATA_POLICY}</p>
                <Link to="/terminos" className="inline-flex min-h-11 items-center underline underline-offset-4">Ver términos y privacidad</Link>
              </details>
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="min-h-11 rounded-sm px-1 text-sm font-medium text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  Iniciar sesión
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
