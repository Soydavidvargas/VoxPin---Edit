import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  generarInvitacion,
  obtenerEquipoCampana,
  eliminarEntrevistadorCampana,
  obtenerBaseOriginParaCompartir,
  EntrevistadorActivo,
  EnlaceEnEspera,
} from '../../utils/invitationService';

export interface ModuloEntrevistadoresProps {
  campanaId?: string;
  sessionToken?: string;
  tipoPlan?: string;
  limiteCupos?: number;
  onSyncInterviewers?: (activos: EntrevistadorActivo[]) => void;
  onNavigateToJoin?: (token: string) => void;
}

export const ModuloEntrevistadores: React.FC<ModuloEntrevistadoresProps> = ({
  campanaId,
  sessionToken,
  tipoPlan = 'Campaña Comunal',
  limiteCupos = 15,
  onSyncInterviewers,
}) => {
  const [entrevistadores, setEntrevistadores] = useState<EntrevistadorActivo[]>([]);
  const [enlacesEnEspera, setEnlacesEnEspera] = useState<EnlaceEnEspera[]>([]);
  const [copiadoId, setCopiadoId] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const syncRef = useRef(onSyncInterviewers);
  syncRef.current = onSyncInterviewers;
  const teamRequest = useRef(0);

  const cargarEquipo = useCallback(async () => {
    const requestId = ++teamRequest.current;
    try {
      const team = await obtenerEquipoCampana(campanaId, sessionToken);
      if (requestId !== teamRequest.current) return;
      setEntrevistadores(team.activos);
      setEnlacesEnEspera(team.en_espera.map((item) => ({
        ...item,
        url_invitacion: obtenerBaseOriginParaCompartir() + '/unirse/' + encodeURIComponent(item.token),
      })));
      syncRef.current?.(team.activos);
    } catch (error) {
      if (requestId === teamRequest.current) {
        setErrorMessage(error instanceof Error ? error.message : 'No se pudo cargar el equipo.');
      }
    }
  }, [campanaId, sessionToken]);

  useEffect(() => {
    void cargarEquipo();
    const interval = setInterval(cargarEquipo, 4000);
    return () => {
      clearInterval(interval);
      teamRequest.current++;
    };
  }, [cargarEquipo]);

  // Portapapeles con fallback seguro (execCommand si clipboard API falla)
  const copiarFallback = (text: string) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '0';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      return true;
    } catch (err) {
      console.warn('Fallback execCommand falló:', err);
      return false;
    }
  };

  // Copiar enlace con confirmación inmediata
  const handleCopiar = (id: string, url: string) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(() => {
          setCopiadoId(id);
          setTimeout(() => setCopiadoId(null), 2000);
        })
        .catch(() => {
          copiarFallback(url);
          setCopiadoId(id);
          setTimeout(() => setCopiadoId(null), 2000);
        });
    } else {
      copiarFallback(url);
      setCopiadoId(id);
      setTimeout(() => setCopiadoId(null), 2000);
    }
  };

  const ejecutarCopiadoSeguro = (url: string, id: string) => {
    handleCopiar(id, url);
  };

  const handleGenerarEnlaceDirecto = async () => {
    if (cargando) return;
    setCargando(true);
    setErrorMessage(null);
    try {
      const invitation = await generarInvitacion(campanaId, sessionToken);
      const url = obtenerBaseOriginParaCompartir() + '/unirse/' + encodeURIComponent(invitation.token);
      await cargarEquipo();
      handleCopiar(invitation.id, url);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo crear el enlace.');
    } finally {
      setCargando(false);
    }
  };

  const handleEliminar = async (id: string) => {
    if (!window.confirm('¿Deseas retirar este acceso de la campaña?')) return;
    setErrorMessage(null);
    try {
      await eliminarEntrevistadorCampana(id, sessionToken);
      await cargarEquipo();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo retirar el acceso.');
    }
  };

  const totalOcupados = entrevistadores.length + enlacesEnEspera.length;

  return (
    <div className="bg-black border border-white/20 p-5 font-mono text-white max-w-xl mx-auto space-y-4">
      {/* Cabecera y contador de cupos */}
      <div className="flex justify-between items-center border-b border-white/10 pb-3">
        <span className="text-xs uppercase text-gray-400">Equipo {tipoPlan}</span>
        <span className="text-xs font-bold">
          {entrevistadores.length} / {limiteCupos} Activos
        </span>
      </div>

      {/* Alerta de error o límite de cupos */}
      {errorMessage && (
        <div className="p-2.5 bg-red-950/80 border border-red-500/40 text-red-200 text-xs flex justify-between items-center">
          <span>{errorMessage}</span>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-400 hover:text-white ml-2 text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Botón único para invitar */}
      <button
        onClick={handleGenerarEnlaceDirecto}
        disabled={cargando || totalOcupados >= limiteCupos}
        className="w-full bg-white text-black py-2.5 text-xs font-bold uppercase hover:bg-gray-200 transition-colors disabled:opacity-30 cursor-pointer active:scale-98"
      >
        + Generar Enlace de Invitación
      </button>

      {/* Listado Unificado */}
      <div className="space-y-2 pt-2">
        {/* Enlaces en espera */}
        {enlacesEnEspera.map((item) => (
          <div 
            key={item.id} 
            className="bg-neutral-950 border border-white/20 p-2.5 flex items-center justify-between gap-2 mt-2"
          >
            <div className="flex flex-col min-w-0 pr-1">
              <span className="text-[10px] text-amber-400 font-mono font-bold tracking-wider uppercase">
                ● EN ESPERA
              </span>

              {/* Enlace interactivo en color azul, subrayado y con apertura en nueva pestaña */}
              <a
                href={item.url_invitacion}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir enlace en pestaña nueva"
                className="text-[11px] text-blue-400 hover:text-blue-300 underline font-mono truncate max-w-[150px] transition-colors cursor-pointer"
              >
                {item.url_invitacion}
              </a>
            </div>

            {/* Botón de respaldo para copiar */}
            <button
              type="button"
              onClick={() => ejecutarCopiadoSeguro(item.url_invitacion, item.id)}
              className="bg-white text-black font-mono font-bold text-[10px] px-2 py-1 uppercase tracking-wide hover:bg-neutral-200 transition-colors shrink-0 cursor-pointer"
            >
              {copiadoId === item.id ? '¡COPIADO!' : 'COPIAR'}
            </button>
          </div>
        ))}

        {/* Entrevistadores ya registrados */}
        {entrevistadores.map((ent) => (
          <div
            key={ent.id}
            className="flex justify-between items-center bg-neutral-900 border border-white/20 p-3"
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-white truncate mr-2">
              {ent.nombre_completo}
            </span>
            <button
              onClick={() => handleEliminar(ent.id)}
              className="text-xs text-red-400 hover:text-red-300 border border-red-500/30 px-2 py-1 transition-colors cursor-pointer shrink-0"
              title="Eliminar entrevistador"
            >
              Eliminar [X]
            </button>
          </div>
        ))}

        {totalOcupados === 0 && (
          <p className="text-center text-xs text-gray-500 py-4">
            No hay entrevistadores vinculados ni invitaciones activas.
          </p>
        )}
      </div>
    </div>
  );
};
