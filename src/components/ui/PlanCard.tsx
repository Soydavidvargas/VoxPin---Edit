import { Check } from 'lucide-react';

interface PlanCardProps {
  title: string;
  price?: string;
  period?: string;
  description?: string;
  features: string[];
  actionLabel?: string;
  onAction?: () => void;
  premium?: boolean;
}

export function PlanCard({
  title, price, period, description, features, actionLabel, onAction, premium,
}: PlanCardProps) {
  return (
    <article className={`flex min-w-0 flex-col rounded-xl border p-5 sm:p-6 ${premium
      ? 'border-amber-400/60 bg-[#191509]'
      : 'border-neutral-700 bg-neutral-900'
      }`}>
      <h3 className="text-balance text-xl font-semibold text-white">{title}</h3>
      {price && (
        <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-2xl font-bold tracking-tight text-white tabular-nums">{price}</span>
          {period && <span className="text-sm text-neutral-300">{period}</span>}
        </p>
      )}
      {description && <p className="mt-3 text-pretty text-sm text-neutral-300">{description}</p>}
      {features.length > 0 && (
        <ul role="list" className="mt-4 space-y-2 border-t border-white/15 pt-4 text-sm text-neutral-200">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-2">
              <Check aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${premium ? 'text-amber-300' : 'text-emerald-400'}`} />
              <span className="text-pretty">{feature}</span>
            </li>
          ))}
        </ul>
      )}
      {actionLabel && (
        <div className="mt-auto pt-5">
          <button
            type="button"
            onClick={onAction}
            className={`min-h-11 w-full rounded-md border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${premium
              ? 'border-amber-300 bg-amber-300 text-black hover:bg-amber-200'
              : 'border-neutral-500 bg-neutral-800 text-white hover:bg-neutral-700'
              }`}
          >
            {actionLabel}
          </button>
        </div>
      )}
    </article>
  );
}
