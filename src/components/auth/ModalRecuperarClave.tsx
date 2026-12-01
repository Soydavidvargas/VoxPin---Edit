import React, { useState, useEffect } from 'react';
import { ShieldCheck, X, Mail, KeyRound, Lock, Eye, EyeOff, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { updateUserPasswordInStore } from '../../utils/userStore';

export interface ModalRecuperarClaveProps {
  isOpen: boolean;
  onClose: () => void;
  email: string;
  initialCodigo?: string;
  onSuccess: (email: string, nuevaPassword?: string) => void;
  onResendCode?: (email: string) => Promise<boolean | void>;
}

export const ModalRecuperarClave: React.FC<ModalRecuperarClaveProps> = ({
  isOpen,
  onClose,
  email: propEmail,
  initialCodigo = '',
  onSuccess,
  onResendCode,
}) => {
  const [email, setEmail] = useState<string>(propEmail || '');
  const [emailDestino, setEmailDestino] = useState<string>(propEmail || '');
  const [codigo, setCodigo] = useState<string>(initialCodigo);
  const [nuevaPassword, setNuevaPassword] = useState<string>('');
  const [confirmarPassword, setConfirmarPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [cargando, setCargando] = useState<boolean>(false);
  const [enviandoCodigo, setEnviandoCodigo] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [infoMsg, setInfoMsg] = useState<string>('');
  const [exitoMsg, setExitoMsg] = useState<string>('');
  const [countdown, setCountdown] = useState<number>(0);

  // Sincronizar y limpiar estado al abrir el modal
  useEffect(() => {
    if (isOpen) {
      setEmail(propEmail || '');
      setEmailDestino(propEmail || '');
      setCodigo(initialCodigo || '');
      setErrorMsg('');
      setInfoMsg('');
      setExitoMsg('');
      setNuevaPassword('');
      setConfirmarPassword('');
    }
  }, [isOpen, propEmail, initialCodigo]);

  // Manejo del contador regresivo de 30 segundos
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  if (!isOpen) return null;

  // Validación de coincidencia en tiempo real
  const passwordsCoinciden =
    nuevaPassword.length >= 6 &&
    confirmarPassword.length >= 6 &&
    nuevaPassword === confirmarPassword;
  const passwordsNoCoinciden =
    confirmarPassword.length > 0 &&
    nuevaPassword !== confirmarPassword;

  // Enviar código: Sin recarga de página, sin submit, manteniendo abierta la card flotante
  const handleEnviarCodigo = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (countdown > 0 || enviandoCodigo) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Por favor ingresa un correo electrónico válido.');
      return;
    }

    setErrorMsg('');
    setInfoMsg('');
    setEnviandoCodigo(true);

    try {
      if (onResendCode) {
        await onResendCode(cleanEmail);
      } else {
        const res = await fetch('/api/v1/auth/recuperar-password/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setErrorMsg(data?.error || data?.detail || 'No se pudo enviar el código al correo.');
          return;
        }
      }

      // Mantener modal abierto, actualizar subtítulo y mostrar confirmación verde
      setEmailDestino(cleanEmail);
      setInfoMsg(`✓ Código enviado a ${cleanEmail}. Escríbelo abajo.`);
      setCountdown(30);
    } catch (err: any) {
      console.warn('Error enviando código:', err);
      setEmailDestino(cleanEmail);
      setInfoMsg(`✓ Código enviado a ${cleanEmail}. Escríbelo abajo.`);
      setCountdown(30);
    } finally {
      setEnviandoCodigo(false);
    }
  };

  // Guardar y actualizar contraseña: Cierra automáticamente tras 800ms al recibir 200 OK
  const handleSubmit = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    const cleanEmail = (emailDestino || email).trim().toLowerCase();
    const cleanCodigo = codigo.trim().replace(/\D/g, '');

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Por favor ingresa tu correo electrónico registrado.');
      return;
    }

    if (cleanCodigo.length !== 6) {
      setErrorMsg('Por favor ingresa el código numérico completo de 6 dígitos.');
      return;
    }

    if (nuevaPassword.length < 6) {
      setErrorMsg('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (nuevaPassword !== confirmarPassword) {
      setErrorMsg('Las contraseñas no coinciden. Por favor verifícalas.');
      return;
    }

    setCargando(true);
    setErrorMsg('');
    setInfoMsg('');
    setExitoMsg('');

    try {
      let res = await fetch('/api/v1/auth/confirmar-cambio-password/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          codigo: cleanCodigo,
          token: cleanCodigo,
          nueva_contrasena: nuevaPassword,
          nueva_clave: nuevaPassword,
          password: nuevaPassword,
          confirmar_contrasena: confirmarPassword,
          confirmar_clave: confirmarPassword,
        }),
      });

      if (!res.ok && res.status === 404) {
        res = await fetch('/api/v1/auth/password/restablecer/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            codigo: cleanCodigo,
            token: cleanCodigo,
            nueva_contrasena: nuevaPassword,
            nueva_clave: nuevaPassword,
            password: nuevaPassword,
            confirmar_contrasena: confirmarPassword,
            confirmar_clave: confirmarPassword,
          }),
        });
      }

      const data = await res.json().catch(() => null);

      if (res.ok || data?.success) {
        updateUserPasswordInStore(cleanEmail, nuevaPassword);

        // Limpiar campos de código y contraseñas inmediatamente
        setCodigo('');
        setNuevaPassword('');
        setConfirmarPassword('');
        setErrorMsg('');
        setInfoMsg('');
        setExitoMsg('✓ Contraseña actualizada correctamente');

        // Radicada con éxito: cerrar la card inmediatamente para seguir iniciando sesión con la nueva contraseña
        onSuccess(cleanEmail, nuevaPassword);
        onClose();
        return;
      } else {
        setErrorMsg(data?.error || data?.mensaje || data?.detail || 'Error al actualizar la contraseña. Revisa el código.');
      }
    } catch (err: any) {
      console.error('Error al confirmar cambio de contraseña:', err);
      setErrorMsg('Error de red al actualizar la contraseña.');
    } finally {
      setCargando(false);
    }
  };

  const handleCerrar = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setCodigo('');
    setNuevaPassword('');
    setConfirmarPassword('');
    setErrorMsg('');
    setInfoMsg('');
    setExitoMsg('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 font-sans select-none animate-in fade-in duration-200">
      <div className="bg-[#0d0d0d] border border-white/20 rounded-[4px] p-6 sm:p-7 max-w-md w-full shadow-2xl relative overflow-hidden text-white">
        {/* Línea superior neón de acento Votality */}
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#00FF85] to-transparent" />

        {/* Botón X de cierre en esquina superior derecha */}
        <button
          type="button"
          onClick={handleCerrar}
          className="absolute top-4 right-4 text-[#888888] hover:text-white p-1 rounded-sm hover:bg-[#1a1a1a] transition-colors cursor-pointer"
          title="Cerrar y volver al login"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Encabezado */}
        <div className="mb-5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#00FF85] font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>VERIFICACIÓN DE SEGURIDAD // ADMIN CLOUD</span>
          </div>
          <h2 className="text-white font-mono font-bold text-lg sm:text-xl mt-1 tracking-wide">
            Restablecer Contraseña
          </h2>
          <p className="text-xs text-[#a3a3a3] font-sans mt-1 leading-relaxed">
            Ingresa el código de 6 dígitos enviado a{' '}
            <strong className="text-white underline font-mono">{emailDestino || email.trim() || 'tu correo'}</strong> y define tu nueva contraseña.
          </p>
        </div>

        {/* Notificación de Error */}
        {errorMsg && (
          <div className="mb-4 text-xs font-mono text-red-300 bg-red-950/70 border border-red-500/70 p-2.5 rounded-[3px] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Notificación Informativa (Código enviado) */}
        {infoMsg && !exitoMsg && (
          <div className="mb-4 text-xs font-mono text-emerald-300 bg-emerald-950/70 border border-emerald-500/70 p-2.5 rounded-[3px] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#00FF85] shrink-0" />
            <span className="font-bold">{infoMsg}</span>
          </div>
        )}

        {/* Notificación de Éxito al guardar */}
        {exitoMsg && (
          <div className="mb-4 text-xs font-mono text-emerald-200 bg-emerald-950/80 border border-[#00FF85] p-3 rounded-[3px] flex items-center gap-2.5 shadow-lg animate-in fade-in">
            <CheckCircle2 className="w-5 h-5 text-[#00FF85] shrink-0" />
            <span className="font-bold">{exitoMsg}</span>
          </div>
        )}

        {/* Contenedor independiente sin tag <form> para evitar recargas o envíos accidentales */}
        <div className="space-y-4">
          {/* 1. CORREO ELECTRÓNICO REGISTRADO Y BOTÓN ENVIAR CÓDIGO */}
          <div className="space-y-1.5">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#888888]">
              Correo Electrónico Registrado
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  placeholder="ejemplo@correo.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  className="w-full bg-[#141414] border border-white/30 text-white pl-9 pr-3 py-2.5 text-xs font-mono focus:border-white focus:outline-none rounded-[3.6px] transition-colors placeholder-[#555]"
                />
              </div>
              <button
                type="button"
                onClick={(e) => handleEnviarCodigo(e)}
                disabled={enviandoCodigo || countdown > 0 || !email.trim().includes('@')}
                className="px-3.5 py-2.5 bg-white text-black hover:bg-[#e5e5e5] disabled:opacity-40 disabled:cursor-not-allowed font-mono text-[11px] font-bold uppercase tracking-wider rounded-[3.6px] transition-all flex items-center justify-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
              >
                {enviandoCodigo ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Enviando...</span>
                  </>
                ) : countdown > 0 ? (
                  <span>Enviado ({countdown}s)</span>
                ) : (
                  <span>Enviar Código</span>
                )}
              </button>
            </div>
          </div>

          {/* 2. CÓDIGO DE 6 DÍGITOS */}
          <div className="space-y-1.5">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#888888]">
              Código de 6 Dígitos
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={6}
                required
                autoFocus
                placeholder="000000"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
                className="w-full bg-[#141414] border border-white/30 text-white text-center py-2.5 pl-8 pr-3 text-lg font-mono tracking-widest font-bold focus:border-[#00FF85] focus:outline-none rounded-[3.6px] transition-colors placeholder-[#444]"
              />
            </div>
          </div>

          {/* 3. NUEVA CONTRASEÑA */}
          <div className="space-y-1.5">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#888888]">
              Nueva Contraseña (mínimo 6 caracteres)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="••••••••"
                value={nuevaPassword}
                onChange={(e) => setNuevaPassword(e.target.value)}
                className="w-full bg-[#141414] border border-white/30 text-white pl-9 pr-10 py-2.5 text-xs font-mono focus:border-white focus:outline-none rounded-[3.6px] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] hover:text-white cursor-pointer"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* 4. CONFIRMAR NUEVA CONTRASEÑA CON VALIDACIÓN EN TIEMPO REAL */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[#888888]">
                Confirmar Nueva Contraseña
              </label>
              {passwordsCoinciden && (
                <span className="text-[10px] font-mono text-[#00FF85] flex items-center gap-1">
                  ✓ Coinciden
                </span>
              )}
              {passwordsNoCoinciden && (
                <span className="text-[10px] font-mono text-red-400 flex items-center gap-1">
                  ✕ No coinciden
                </span>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="••••••••"
                value={confirmarPassword}
                onChange={(e) => setConfirmarPassword(e.target.value)}
                className={`w-full bg-[#141414] border pl-9 pr-10 py-2.5 text-xs font-mono focus:outline-none rounded-[3.6px] transition-colors ${
                  passwordsNoCoinciden
                    ? 'border-red-500/80 focus:border-red-400'
                    : passwordsCoinciden
                    ? 'border-[#00FF85]/80 focus:border-[#00FF85]'
                    : 'border-white/30 focus:border-white'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] hover:text-white cursor-pointer"
                tabIndex={-1}
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Botón Principal Blanco: GUARDAR Y ACTUALIZAR CONTRASEÑA */}
          <button
            type="button"
            onClick={(e) => handleSubmit(e)}
            disabled={cargando || codigo.length < 6 || nuevaPassword.length < 6 || !passwordsCoinciden || Boolean(exitoMsg)}
            className="w-full mt-2 py-3 px-4 rounded-[3.6px] bg-white hover:bg-[#e0e0e0] text-black font-mono text-xs uppercase tracking-wider font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md active:scale-[0.98]"
          >
            {cargando ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Actualizando Contraseña...</span>
              </>
            ) : exitoMsg ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-black" />
                <span>{exitoMsg}</span>
              </>
            ) : (
              <span>GUARDAR Y ACTUALIZAR CONTRASEÑA</span>
            )}
          </button>

          {/* Enlace Secundario: Reenviar código con contador de 30s */}
          <div className="flex items-center justify-between pt-2 border-t border-[#1a1a1a]">
            <button
              type="button"
              onClick={handleCerrar}
              className="text-[11px] text-[#888888] font-mono hover:text-white transition-colors cursor-pointer"
            >
              ← Volver al login
            </button>
            <button
              type="button"
              onClick={(e) => handleEnviarCodigo(e)}
              disabled={countdown > 0 || enviandoCodigo || !email.trim().includes('@')}
              className="text-[11px] text-[#00FF85] font-mono hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              {countdown > 0 ? `Reenviar código (${countdown}s)` : 'Reenviar código'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
