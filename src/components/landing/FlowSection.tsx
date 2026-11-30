import React from 'react';
import { 
  Smartphone, 
  MapPin, 
  BarChart3, 
  FileSpreadsheet
} from 'lucide-react';
import { ScrollReveal } from '../ui/ScrollReveal';
import { useSkeleton } from '../../context/SkeletonContext';
import { Skeleton, SkeletonBadge } from '../ui/Skeleton';

export const FlowSection: React.FC = () => {
  const { isSkeleton } = useSkeleton();

  const steps = [
    {
      num: '01',
      title: 'Registra la encuesta',
      desc: 'Completa el formulario desde el celular.',
      icon: Smartphone,
    },
    {
      num: '02',
      title: 'Marca el lugar',
      desc: 'Las encuestas de una misma dirección aparecen juntas en el mapa.',
      icon: MapPin,
    },
    {
      num: '03',
      title: 'Consulta las respuestas',
      desc: 'Revisa cuántas encuestas llevan y compara los resultados por zona.',
      icon: BarChart3,
    },
    {
      num: '04',
      title: 'Descarga los resultados',
      desc: 'Exporta los resultados en PDF o Excel si tu plan lo incluye.',
      icon: FileSpreadsheet,
    },
  ];

  return (
    <section id="flujo" className="py-24 border-b border-[#2e2e2e] relative bg-transparent">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        
        {/* Section Header */}
        <ScrollReveal delay={0} className="max-w-3xl mb-16">
          {isSkeleton ? (
            <div className="space-y-4">
              <SkeletonBadge width={180} />
              <Skeleton className="h-10 sm:h-12 w-4/5 rounded-[3.6px]" />
              <div className="space-y-2 pt-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-10/12" />
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-4xl sm:text-5xl font-normal text-white tracking-[-0.03em] leading-[0.95]">
                Cómo funciona
              </h2>
            </>
          )}
        </ScrollReveal>

        {/* 4 Steps Grid (Live or Skeleton) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {isSkeleton ? (
            /* SKELETON WIREFRAME FOR THE 4 CARDS */
            steps.map((step, idx) => (
              <div 
                key={step.num}
                className="relative rounded-[3.6px] bg-[#141414] border border-[#2e2e2e] p-6 flex flex-col justify-between h-full skeleton-shimmer min-h-[300px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <Skeleton className="h-8 w-12 rounded-[3.6px]" />
                    <SkeletonBadge width={60} />
                  </div>

                  <Skeleton className="h-6 w-3/4 mb-3 rounded-[3.6px]" />
                  <Skeleton className="h-3.5 w-1/2 mb-5 rounded-[3.6px]" />

                  <div className="space-y-2">
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3.5 w-11/12" />
                    <Skeleton className="h-3.5 w-4/5" />
                  </div>
                </div>

                <div className="pt-6 mt-6 border-t border-[#222] flex items-center justify-between">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-4 w-4 rounded-full" />
                </div>
              </div>
            ))
          ) : (
            steps.map((step, idx) => {
              const Icon = step.icon;
              const stepImages = [
                '/assets/images/landing-mobile-field.webp',
                '/assets/images/landing-gis-map.webp',
                '/assets/images/landing-territory-cluster.webp',
                '/assets/images/landing-analytics-dashboard.webp',
              ];
              return (
                <ScrollReveal
                  key={step.num}
                  delay={idx * 120}
                  className="h-full"
                >
                  <div className="relative rounded-[3.6px] bg-[#141414] border border-[#2e2e2e] p-5 hover:border-white transition-colors flex flex-col justify-between h-full group">
                    <div>
                      {/* Imagen optimizada en formato WebP con Lazy Loading nativo */}
                      <div className="relative overflow-hidden rounded-[3px] border border-[#2a2a2a] mb-4 aspect-video bg-[#0d0d0d]">
                        <picture>
                          <source srcSet={stepImages[idx]} type="image/webp" />
                          <img
                            src={stepImages[idx]}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            width="400"
                            height="225"
                            className="w-full h-full object-cover grayscale contrast-125 group-hover:grayscale-0 group-hover:scale-105 transition-all duration-500 opacity-80 group-hover:opacity-100"
                          />
                        </picture>
                        <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-transparent to-transparent pointer-events-none" />
                      </div>

                      <h3 className="text-xl font-normal text-white tracking-[-0.03em] mb-1">
                        {step.title}
                      </h3>
                      
                      <p className="text-sm text-[#8a8a8a] leading-[1.6]">
                        {step.desc}
                      </p>
                    </div>

                    <div className="pt-5 mt-5 border-t border-[#2e2e2e] flex items-center justify-between font-mono text-[11px] text-[#8a8a8a]">
                      <span>Paso {idx + 1}</span>
                      <Icon className="w-4 h-4 text-[#8a8a8a] group-hover:text-emerald-400 transition-colors" />
                    </div>
                  </div>
                </ScrollReveal>
              );
            })
          )}

        </div>

      </div>
    </section>
  );
};

