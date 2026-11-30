import { AlertTriangle } from 'lucide-react';
import { TutorialVideos } from '../ui/TutorialVideos';

export function LandingVideoCarousel() {
  return (
    <section
      id="videos-demostracion"
      aria-labelledby="videos-demostracion-heading"
      className="relative z-10 border-b border-neutral-800 bg-neutral-950 py-12 font-sans sm:py-16"
    >
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <h2 id="videos-demostracion-heading" className="mb-5 text-2xl font-bold text-white sm:text-3xl">
          Aprende con estos videos
        </h2>
        <TutorialVideos />

        <p
          id="advertencia-beta-landing"
          className="mt-5 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-950/30 p-3 text-sm leading-relaxed text-amber-100"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <span>
            La búsqueda de direcciones está en prueba. Confirma el punto en el mapa antes de guardar.
          </span>
        </p>
      </div>
    </section>
  );
}
