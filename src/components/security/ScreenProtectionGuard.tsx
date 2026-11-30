import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, Lock, EyeOff } from 'lucide-react';

interface ScreenProtectionGuardProps {
  enabled?: boolean;
  adminEmail?: string;
  children: React.ReactNode;
}

/**
 * Capa de seguridad antirrobo y bloqueo de capturas de pantalla para vistas autenticadas del Administrador:
 * - Deshabilita clic derecho (onContextMenu)
 * - Bloquea atajos: Ctrl+P, Ctrl+S, F12, Ctrl+Shift+I/J/C, Ctrl+U
 * - Detecta PrintScreen (keydown/keyup), limpia portapapeles y activa cortina negra
 * - Pantalla negra automática (bg-black z-50) + blur al perder foco (window.blur / visibilitychange)
 *   hasta que el usuario vuelva a hacer clic dentro de la pestaña.
 */
export const ScreenProtectionGuard: React.FC<ScreenProtectionGuardProps> = ({
  enabled = true,
  adminEmail,
  children,
}) => {
  const [isShieldActive, setIsShieldActive] = useState(false);
  const [shieldReason, setShieldReason] = useState<string>(
    'Pérdida de foco o herramienta de recorte detectada'
  );
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);

  const triggerNotice = useCallback((msg: string) => {
    setSecurityNotice(msg);
    window.setTimeout(() => {
      setSecurityNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const clearClipboardSafely = useCallback(() => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText('').catch(() => {});
      }
    } catch {
      // Silencioso si el navegador restringe el portapapeles sin foco
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerNotice('Menú contextual bloqueado por política de seguridad Votality.');
      return false;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const code = (e.code || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      // PrintScreen / ImprPant o Win+Shift+S / Cmd+Shift+3/4/5 (activación síncrona instantánea 0ms)
      const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(key);
      const isWinSnip = (e.metaKey || e.ctrlKey) && e.shiftKey && key === 's';
      if (key === 'printscreen' || code === 'printscreen' || e.keyCode === 44 || isMacShot || isWinSnip) {
        e.preventDefault();
        e.stopPropagation();
        const shieldEl = document.getElementById('votality-anti-capture-shield');
        if (shieldEl) shieldEl.style.display = 'flex';
        clearClipboardSafely();
        setShieldReason('Intento de captura de pantalla bloqueado');
        setIsShieldActive(true);
        triggerNotice('Captura de pantalla bloqueada. Portapapeles limpiado.');
        return;
      }

      // F12 (DevTools)
      if (key === 'f12' || e.keyCode === 123) {
        e.preventDefault();
        e.stopPropagation();
        triggerNotice('Herramientas de desarrollador bloqueadas en vista protegida.');
        return;
      }

      // Ctrl+Shift+I / Ctrl+Shift+J / Ctrl+Shift+C / Cmd+Option+I
      if (
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
        (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
        e.stopPropagation();
        triggerNotice('Inspección técnica bloqueada en sesión de Administrador.');
        return;
      }

      // Ctrl+P (Imprimir)
      if (ctrlOrMeta && key === 'p') {
        e.preventDefault();
        e.stopPropagation();
        triggerNotice('Impresión directa (Ctrl+P) deshabilitada por protección de datos.');
        return;
      }

      // Ctrl+S (Guardar página)
      if (ctrlOrMeta && key === 's') {
        e.preventDefault();
        e.stopPropagation();
        triggerNotice('Guardado local (Ctrl+S) deshabilitado en modo Nube Segura.');
        return;
      }

      // Ctrl+U (Ver código fuente)
      if (ctrlOrMeta && key === 'u') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Combinación de recorte Windows / macOS (Win+Shift+S / Cmd+Shift+3/4/5)
      if (e.metaKey && e.shiftKey && ['s', '3', '4', '5'].includes(key)) {
        e.preventDefault();
        clearClipboardSafely();
        setShieldReason('Atajo de captura de pantalla del sistema detectado');
        setIsShieldActive(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const code = (e.code || '').toLowerCase();
      if (key === 'printscreen' || code === 'printscreen' || e.keyCode === 44) {
        clearClipboardSafely();
        setShieldReason('Intento de captura de pantalla (PrintScreen) bloqueado');
        setIsShieldActive(true);
      }
    };

    const handleWindowBlur = () => {
      setShieldReason('Ventana fuera de foco (protección contra recortes y capturas)');
      setIsShieldActive(true);
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState !== 'visible') {
        setShieldReason('Pestaña oculta o cambio de aplicación detectado');
        setIsShieldActive(true);
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [enabled, clearClipboardSafely, triggerNotice]);

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <div
      className="votality-screen-protected relative w-full h-full select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        triggerNotice('Clic derecho deshabilitado por política antirrobo Votality.');
      }}
    >
      {/* Contenido protegido con blur automático mientras el escudo está activo */}
      <div
        className={`w-full h-full transition-all duration-100 ${
          isShieldActive ? 'blur-2xl brightness-0 pointer-events-none' : ''
        }`}
        aria-hidden={isShieldActive}
      >
        {children}
      </div>

      {/* Aviso temporal discreto cuando se bloquea un atajo */}
      {securityNotice && !isShieldActive && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9998] bg-[#0a0a0a] border border-amber-500/70 text-amber-300 px-4 py-2 rounded-sm font-mono text-[11px] flex items-center gap-2 shadow-[0_8px_30px_rgba(0,0,0,0.9)] pointer-events-none">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>{securityNotice}</span>
        </div>
      )}

      {/* Cortina negra opaca automática al perder foco o detectar captura (siempre montada para activación instantánea 0ms) */}
      <div
        id="votality-anti-capture-shield"
        onClick={() => setIsShieldActive(false)}
        className="fixed inset-0 bg-black z-50 flex-col items-center justify-center p-6 text-center cursor-pointer select-none"
        style={{ zIndex: 99999, display: isShieldActive ? 'flex' : 'none' }}
        role="alertdialog"
        aria-modal="true"
        aria-label="Contenido Protegido Votality"
      >
          <div className="max-w-md w-full border border-white/25 bg-[#080808] rounded-sm p-8 space-y-5 shadow-[0_0_80px_rgba(0,0,0,1)]">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#121212] border border-white/30 flex items-center justify-center">
              <EyeOff className="w-7 h-7 text-white" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#141414] border border-[#333333] rounded-xs font-mono text-[10px] text-[#00FF85] uppercase tracking-widest">
                <Lock className="w-3 h-3" />
                <span>ESCUDO ANTIRROBO ACTIVO</span>
              </div>
              <h2 className="font-mono text-lg sm:text-xl font-bold uppercase tracking-widest text-white pt-1">
                CONTENIDO PROTEGIDO - VOTALITY
              </h2>
              <p className="font-mono text-[11px] text-[#888888] leading-relaxed">
                {shieldReason}. La interfaz se oculta automáticamente para prevenir capturas de pantalla y fugas de información ciudadana.
              </p>
            </div>

            {adminEmail && (
              <div className="py-2 px-3 bg-[#0e0e0e] border border-[#222222] rounded-xs font-mono text-[10px] text-[#666666] truncate">
                Sesión auditada: <span className="text-[#cccccc]">{adminEmail}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsShieldActive(false)}
              className="w-full py-2.5 px-4 bg-white hover:bg-[#e5e5e5] text-black font-mono text-xs font-bold uppercase tracking-wider rounded-sm transition-colors cursor-pointer"
            >
              Hacer clic para reanudar sesión protegida
            </button>
          </div>
        </div>
    </div>
  );
};
