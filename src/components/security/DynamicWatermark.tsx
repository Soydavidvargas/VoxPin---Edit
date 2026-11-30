import React, { useEffect, useState } from 'react';

interface DynamicWatermarkProps {
  adminEmail: string;
  label?: string;
}

/**
 * Marca de agua dinámica sutil y no intrusiva sobre las tablas del Padrón de Encuestados
 * con el correo electrónico del Administrador activo y la fecha/hora actual.
 */
export const DynamicWatermark: React.FC<DynamicWatermarkProps> = ({
  adminEmail,
  label = 'VOTALITY CONFIDENCIAL',
}) => {
  const [timestamp, setTimestamp] = useState<string>(() =>
    new Date().toLocaleString('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  );

  useEffect(() => {
    const interval = window.setInterval(() => {
      setTimestamp(
        new Date().toLocaleString('es-CO', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      );
    }, 30000);
    return () => window.clearInterval(interval);
  }, []);

  const watermarkText = `${adminEmail || 'admin@votality.com'} • ${timestamp}`;
  const tiles = Array.from({ length: 18 }, (_, i) => i);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-20 overflow-hidden"
    >
      <div className="w-[150%] h-[150%] -ml-[25%] -mt-[15%] grid grid-cols-3 gap-x-12 gap-y-20 items-center justify-items-center -rotate-24 opacity-[0.085]">
        {tiles.map((idx) => (
          <div
            key={idx}
            className="flex flex-col items-center text-center whitespace-nowrap font-mono"
          >
            <span className="text-[11px] font-bold tracking-[0.22em] text-white uppercase">
              {label}
            </span>
            <span className="text-[10px] text-[#dddddd] tracking-wider mt-0.5">
              {watermarkText}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
