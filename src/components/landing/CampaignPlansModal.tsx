import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { CAMPAIGN_DATA_POLICY, CAMPAIGN_PLAN_TIERS, type CampaignPlanTier } from '../../data/planCatalog';
import { PlanCard } from '../ui/PlanCard';

export { CAMPAIGN_PLAN_TIERS, type CampaignPlanTier } from '../../data/planCatalog';

interface CampaignPlansModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPlan: (plan: CampaignPlanTier) => void;
  onOpenLogin?: () => void;
  title?: string;
}

export function CampaignPlansModal({
  isOpen, onClose, onSelectPlan, onOpenLogin, title = 'Licencias de campaña',
}: CampaignPlansModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;

    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="campaign-plans-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto w-[calc(100%-1.5rem)] max-w-5xl overflow-hidden rounded-xl border border-neutral-700 bg-neutral-950 p-0 text-white shadow-xl backdrop:bg-black/80"
    >
      {isOpen && (
        <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col">
          <div className="flex items-start justify-between gap-2 border-b border-neutral-800 px-4 py-3 sm:px-6">
            <div>
              <h2 id="campaign-plans-heading" className="text-balance text-xl font-semibold sm:text-2xl">{title}</h2>
              <p className="mt-1 text-sm text-neutral-300">Un solo pago por 6 meses.</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar licencias"
              className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>

          <div className="min-h-0 overflow-y-auto p-4 sm:p-6">
            <div className="grid gap-3 md:grid-cols-3">
              {CAMPAIGN_PLAN_TIERS.map((plan) => {
                const name = plan.nombre.replace('Plan Campaña ', '');
                return (
                  <PlanCard
                    key={plan.id}
                    title={name}
                    price={plan.precio}
                    description={plan.nivel}
                    features={[
                      `Hasta ${plan.limiteEncuestadores} encuestadores`,
                      `Hasta ${plan.limitePines.toLocaleString('es-CO')} lugares en el mapa`,
                    ]}
                    actionLabel={`Elegir ${name.toLowerCase()}`}
                    onAction={() => onSelectPlan(plan)}
                  />
                );
              })}
            </div>

            <p className="mt-4 text-sm text-neutral-300">
              Todas incluyen estadísticas, invitaciones para tu equipo y un mapa privado sin anuncios.
            </p>
            <details className="mt-2 max-w-2xl text-sm text-neutral-300">
              <summary className="min-h-11 w-fit cursor-pointer rounded-sm py-3 font-medium text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400">
                Vigencia y copia de tus datos
              </summary>
              <p className="text-pretty leading-relaxed">{CAMPAIGN_DATA_POLICY}</p>
              <Link to="/terminos" onClick={onClose} className="inline-flex min-h-11 items-center underline underline-offset-4">Ver términos y privacidad</Link>
            </details>
            {onOpenLogin && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLogin();
                }}
                className="min-h-11 rounded-sm text-sm font-medium text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                Iniciar sesión
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
