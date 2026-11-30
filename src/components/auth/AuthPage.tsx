import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  KeyRound,
  MapPin,
  Crosshair,
} from 'lucide-react';
import { CampaignPlanTier } from '../landing/CampaignPlansModal';
import { ModalRecuperarClave } from './ModalRecuperarClave';

export interface PlanInfo {
  codigo: string;
  nombre: string;
  limite_encuestadores: number;
  limite_pines: number;
}

export interface UserSession {
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  addonPacks?: number;
  planExpiresAt?: string;
  rememberSession?: boolean;
  provider: 'email';
  planTier?: string;
  role?: string;
  plan?: PlanInfo;
  campana_id?: string | null;
  token?: string;
  projectName?: string;
  proyecto_nombre?: string;
  adminName?: string;
}

interface AuthPageProps {
  onBackToLanding: () => void;
  onLoginSuccess: (user: UserSession) => void;
  onRegisterSuccess?: (user: UserSession, selectedPlan?: CampaignPlanTier | null) => void;
  initialMode?: 'login' | 'register';
  selectedPlan?: CampaignPlanTier | null;
}

type AuthMode = 'login' | 'register';

export const AuthPage: React.FC<AuthPageProps> = ({
  onBackToLanding,
  onLoginSuccess,
  onRegisterSuccess,
  initialMode = 'login',
  selectedPlan,
}) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Form states (Inputs start completely blank)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const vEmail = params.get('verifyEmail');
    const vCode = params.get('code');
    if (vEmail && vCode) {
      setMode('register');
      setEmail(vEmail);
      setVerificationCode(vCode.replace(/\D/g, '').slice(0, 6));
      setSuccessMessage('Completa tus datos para confirmar el código.');
    }
  }, []);
  const [mostrarModalRecuperacion, setMostrarModalRecuperacion] = useState(false);
  const [recuperarEmail, setRecuperarEmail] = useState('');
  const [initialCodigo, setInitialCodigo] = useState('');

  // Detección de enlace directo de recuperación desde el email (?email=...&codigo=... o ?reset=1&email=...)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlEmail = params.get('email') || '';
      const urlCodigo = params.get('codigo') || params.get('token') || '';
      const hasReset = params.get('reset') === '1' || window.location.hash.includes('recuperar');

      if (urlEmail) {
        setEmail(urlEmail);
        setRecuperarEmail(urlEmail);
      }
      if (urlCodigo) {
        setInitialCodigo(urlCodigo);
      }

      // Si contiene ?email=...&codigo=... (o ?reset=1), abre automáticamente la Card Modal Flotante
      if ((urlEmail && urlCodigo) || (hasReset && urlEmail) || urlCodigo || hasReset) {
        setMostrarModalRecuperacion(true);
      }
    } catch (e) {
      console.warn('Error leyendo parámetros de recuperación en AuthPage:', e);
    }
  }, []);

  // Al pulsar ¿Olvidaste tu contraseña?, apertura limpia sin enviar correo y con input vacío
  const handleOlvidoPasswordClick = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setErrorMessage(null);
    setSuccessMessage(null);
    setRecuperarEmail('');
    setInitialCodigo('');
    setMostrarModalRecuperacion(true);
  };

  // Reset notices when changing mode
  useEffect(() => {
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [mode]);

  // Password strength calculation
  const getPasswordStrength = (pass: string) => {
    let score = 0;
    if (pass.length >= 8) score++;
    if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) score++;
    if (/\d/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;
    return score; // 0 to 4
  };

  const passwordScore = getPasswordStrength(password);

  // =========================================================================
  // 1. UNIFIED REGISTRATION SUBMIT (CLOUD API ONLY - ADMIN / DIRECTOR WEB)
  // =========================================================================
  const handleUnifiedRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!fullName.trim()) {
      setErrorMessage('Por favor ingresa tu nombre completo.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage('Por favor ingresa un correo electrónico válido.');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMessage('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Las contraseñas no coinciden.');
      return;
    }

    // Paso previo obligatorio: Enviar y verificar código de 6 dígitos al correo real
    if (!pendingVerification && !verificationCode) {
      setIsLoading(true);
      try {
        const res = await fetch('/api/auth/send-verification-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, name: fullName.trim() }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setErrorMessage(data.detail || 'No se pudo enviar el código de verificación.');
          setIsLoading(false);
          return;
        }
        setPendingVerification(true);
        setSuccessMessage(`Enviamos un código de 6 dígitos a ${cleanEmail}. Ingrésalo para verificar tu cuenta.`);
      } catch {
        setErrorMessage('Error de conexión al enviar el código de verificación.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (verificationCode.trim().length !== 6) {
      setErrorMessage('Ingresa el código de 6 dígitos enviado a tu correo.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/auth/registro/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': 'web',
        },
        body: JSON.stringify({
          nombre: fullName.trim(),
          email: cleanEmail,
          password: password,
          codigo: verificationCode.trim(),
          client_platform: 'web',
        }),
      });

      const data = await res.json().catch(() => null);

      if (res.ok && (data?.success || data?.token || data?.usuario)) {
        const u = data.usuario || data.user;
        const planObj = data.usuario?.plan || data.user?.plan;
        const planTier = planObj?.codigo || data.user?.planTier || 'FREE';
        const role = u?.rol || u?.role || 'USUARIO_FREE';

        const user: UserSession = {
          id: u?.id,
          name: u?.nombre_completo || u?.name || fullName.trim(),
          email: cleanEmail,
          provider: 'email',
          planTier: planTier,
          role: role,
          plan: planObj,
          campana_id: u?.campana_id || `camp_${u?.id || Date.now()}`,
          token: data.token || data.user?.sessionToken,
          addonPacks: Number(u?.addonPacks) || 0,
          planExpiresAt: u?.planExpiresAt,
        };

        if (onRegisterSuccess) onRegisterSuccess(user, selectedPlan);
        else onLoginSuccess(user);
      } else {
        const errorMsg = data?.error || data?.mensaje || data?.detail;
        setErrorMessage(errorMsg || 'No se pudo completar el registro en la nube.');
      }
    } catch {
      setErrorMessage('Error de conexión con el servidor en la nube. Verifica tu conexión a internet e intenta de nuevo.');
    } finally {
      setIsLoading(false);
    }
  };

  // =========================================================================
  // 2. TRADITIONAL LOGIN SUBMIT (ADMIN / DIRECTOR WEB EXCLUSIVO)
  // =========================================================================
  const handleTraditionalLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage('Por favor ingresa un correo electrónico válido.');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMessage('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/auth/login/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': 'web',
        },
        body: JSON.stringify({
          email: cleanEmail,
          password: password,
          client_platform: 'web',
        }),
      });

      const data = await res.json().catch(() => null);

      if (res.ok && (data?.success || data?.token || data?.usuario)) {
        const u = data.usuario || data.user;
        const planObj = data.usuario?.plan || data.user?.plan;
        const planTier = planObj?.codigo || data.user?.planTier || (u?.rol === 'USUARIO_FREE' ? 'FREE' : 'COMUNAL');
        const role = (u?.rol || u?.role || (planTier === 'FREE' ? 'USUARIO_FREE' : 'ADMIN_CAMPANA')).toUpperCase();

        // Separación estricta de roles: Web es exclusivo para Administrador / Director
        if (role === 'ENCUESTADOR') {
          setErrorMessage(
            'El portal Web es exclusivo para Administradores y Directores de Campaña. Los Encuestadores de campo deben ingresar desde la aplicación móvil Android de Votality.'
          );
          return;
        }

        onLoginSuccess({
          rememberSession: rememberMe,
          id: u?.id,
          name: u?.nombre_completo || u?.name || cleanEmail.split('@')[0],
          email: cleanEmail,
          phone: u?.phone || u?.telefono,
          provider: 'email',
          role: role,
          planTier: planTier,
          plan: planObj || {
            codigo: planTier,
            nombre: planTier === 'FREE' ? 'Plan Gratuito / Básico' : `Campaña ${planTier}`,
            limite_encuestadores: planTier === 'FREE' ? 0 : planTier === 'MUNICIPAL' ? 50 : planTier === 'DEPARTAMENTAL' ? 200 : 15,
            limite_pines: planTier === 'FREE' ? 100 : planTier === 'MUNICIPAL' ? 50000 : planTier === 'DEPARTAMENTAL' ? 250000 : 10000,
          },
          campana_id: u?.campana_id || `camp_${u?.id || 'default'}`,
          token: data.token || data.user?.sessionToken,
          addonPacks: Number(u?.addonPacks) || 0,
          planExpiresAt: u?.planExpiresAt,
          projectName: u?.proyecto_nombre || u?.projectName,
          proyecto_nombre: u?.proyecto_nombre || u?.projectName,
        });
      } else {
        const errorMsg = data?.error || data?.mensaje || data?.detail;
        setErrorMessage(errorMsg || 'Credenciales inválidas. Verifica tu correo y contraseña.');
      }
    } catch {
      setErrorMessage('Error de conexión con el servidor en la nube. Verifica tu conexión a internet e intenta nuevamente.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#0a0a0a] text-white font-sans selection:bg-white selection:text-black flex flex-col justify-between overflow-hidden">
      {/* Fondo técnico georreferenciado (Front-2) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        {/* Halo tenue detrás del formulario */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_48%,rgba(255,255,255,0.08)_0%,transparent_43%)]" />

        {/* Cuadrícula técnica */}
        <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,255,255,0.11)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.11)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:radial-gradient(ellipse_at_center,black_8%,transparent_78%)]" />

        {/* Anillos de ubicación */}
        <div className="auth-background-orbit absolute left-1/2 top-1/2 aspect-square w-[78vw] max-w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 shadow-[0_0_18px_rgba(255,255,255,0.14)]" />
        <div className="absolute left-1/2 top-1/2 aspect-square w-[58vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/[0.045]" />

        <span className="auth-location-beacon absolute left-[24%] top-[63%] hidden h-1.5 w-1.5 rounded-full bg-white/55 shadow-[0_0_12px_rgba(255,255,255,0.4)] lg:block" />
        <span className="auth-location-beacon auth-location-beacon-delay absolute right-[25%] top-[34%] hidden h-1 w-1 rounded-full bg-white/45 shadow-[0_0_10px_rgba(255,255,255,0.35)] lg:block" />
        <span className="auth-location-beacon auth-location-beacon-delay-long absolute right-[15%] top-[48%] hidden h-1.5 w-1.5 rounded-full bg-white/50 shadow-[0_0_12px_rgba(255,255,255,0.35)] lg:block" />

        {/* Referencias geográficas decorativas */}
        <div className="absolute left-[12%] top-[30%] hidden items-center gap-2 border border-white/10 bg-black/30 px-2.5 py-2 font-mono text-[9px] tracking-wider text-white/40 lg:flex">
          <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          04.7110° N · BOGOTÁ
        </div>

        <div className="absolute right-[12%] bottom-[29%] hidden items-center gap-2 border border-white/10 bg-black/30 px-2.5 py-2 font-mono text-[9px] tracking-wider text-white/40 lg:flex">
          <Crosshair className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          SECTOR GEOLOCALIZADO
        </div>
      </div>

      {/* Top Header */}
      <header className="relative z-20 border-b border-[#1f1f1f] bg-[#0c0c0c]/80 backdrop-blur-md px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          {!pendingVerification ? (
            <button
              onClick={onBackToLanding}
              className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#888888] hover:text-white transition-colors cursor-pointer group"
            >
              <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
              <span>Volver al inicio</span>
            </button>
          ) : (
            <div className="text-xs font-mono uppercase tracking-wider text-[#00FF85]">
              Verificación Obligatoria
            </div>
          )}

          <div className="flex items-center gap-2">
            <img
              src="/assets/images/isotipo.png"
              alt=""
              className="h-7 w-auto shrink-0 object-contain mix-blend-screen"
            />
            <span className="font-mono text-sm tracking-widest font-bold text-white">VOTALITY</span>
            <span className="text-[#333]">/</span>
            <span className="font-mono text-xs text-[#888] uppercase tracking-wider">ACCESO</span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 max-w-md w-full mx-auto px-4 py-8 sm:py-12 flex-1 flex flex-col justify-center">
        <div className="bg-[#121212]/55 backdrop-blur-xl border border-white/60 rounded-[3.6px] p-6 sm:p-8 shadow-[0_0_0_1px_rgba(255,255,255,0.14),0_0_30px_rgba(255,255,255,0.14),0_24px_64px_rgba(0,0,0,0.65)] relative overflow-hidden">
          <span aria-hidden="true" className="auth-border-trace" />
          {/* Subtle Ambient Border Glow */}
          <div className="absolute top-0 left-0 right-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/50 to-transparent" />

          {/* Form Content */}
          <div className="relative z-10">
            {/* Plan Badge (if entering with plan) */}
            {selectedPlan ? (
              <div className="mb-6 p-4 rounded-[3.6px] bg-[#141414] border border-white font-mono text-xs shadow-md">
                <div className="flex items-center justify-between text-[10px] text-[#888888] uppercase tracking-wider mb-1.5 pb-1.5 border-b border-[#222222]">
                  <span className="flex items-center gap-1.5 text-white font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    PERFIL DE CAMPAÑA
                  </span>
                  <span className="text-white font-bold">{selectedPlan.precio}</span>
                </div>
                <div className="text-sm font-bold text-white font-sans">{selectedPlan.nombre}</div>
                <div className="text-[11px] text-[#888888] font-mono mt-1">
                  [{selectedPlan.nivel}] · Hasta {selectedPlan.limiteEncuestadores} encuestadores · {selectedPlan.limitePines.toLocaleString('es-CO')} pines
                </div>
              </div>
            ) : typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('plan')?.toLowerCase() === 'premium' ? (
              <div className="mb-6 p-4 rounded-[3.6px] bg-[#141414] border border-[#D4AF37] font-mono text-xs shadow-md">
                <div className="flex items-center justify-between text-[10px] text-[#888888] uppercase tracking-wider mb-1.5 pb-1.5 border-b border-[#222222]">
                  <span className="flex items-center gap-1.5 text-[#D4AF37] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
                    PLAN PREMIUM {typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('pagado') === 'true' ? '· PAGO CONFIRMADO' : ''}
                  </span>
                  <span className="text-[#D4AF37] font-bold">$350.000 COP / mes</span>
                </div>
                <div className="text-sm font-bold text-white font-sans">Suscripción Premium (Profesional)</div>
                <div className="text-[11px] text-[#cccccc] font-mono mt-1">
                  Hasta 30 encuestadores · 1.000 pines propios · 100% Sin anuncios · Descarga Excel y PDF
                </div>
              </div>
            ) : null}

            {/* Mode Switcher Tabs (Login vs Register) - Oculto durante verificación obligatoria */}
            {!pendingVerification && (
            <div className="grid grid-cols-2 p-1 rounded-[3.6px] bg-[#161616] border border-[#2e2e2e] mb-6 font-mono text-xs uppercase tracking-wider">
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setSuccessMessage(null);
                  setMode('login');
                }}
                className={`py-2 px-3 rounded-[2.6px] font-bold transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-[#8a8a8a] hover:text-white'
                }`}
              >
                Iniciar Sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setSuccessMessage(null);
                  setMode('register');
                }}
                className={`py-2 px-3 rounded-[2.6px] font-bold transition-all cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-[#8a8a8a] hover:text-white'
                }`}
              >
                Registrarse
              </button>
            </div>
            )}

            {/* ERROR OR SUCCESS NOTICES */}
            {errorMessage && (
              <div className="mb-5 p-3 rounded-[3.6px] bg-[#1f1010] border border-[#802020] text-[#ff8080] font-mono text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div className="mb-5 p-3 rounded-[3.6px] bg-[#101f14] border border-[#208035] text-[#80ff9f] font-mono text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{successMessage}</span>
              </div>
            )}

            <div className="space-y-5">
              {/* 1. REGISTRARSE */}
              {mode === 'register' && (
                <form onSubmit={handleUnifiedRegisterSubmit} className="space-y-4">
                  {pendingVerification ? (
                    <div className="space-y-4">
                      <div className="p-3.5 bg-[#07120d] border border-[#00FF85]/40 rounded-sm space-y-1.5">
                        <div className="font-mono text-xs font-bold text-[#00FF85] uppercase">
                          Verificación de Correo Electrónico
                        </div>
                        <p className="text-xs text-[#cccccc] leading-relaxed">
                          Ingresa el código de 6 dígitos que enviamos a <strong className="text-white">{email}</strong> para confirmar que tu correo es real.
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                          Código de Verificación (6 dígitos)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={verificationCode}
                          onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full bg-[#161616] text-[#00FF85] text-center text-2xl font-mono font-bold tracking-[0.5em] py-3 border border-[#3a3a3a] focus:border-[#00FF85] rounded-[3.6px] focus:outline-none"
                          autoFocus
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs font-mono">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingVerification(false);
                            setVerificationCode('');
                            setErrorMessage(null);
                            setSuccessMessage(null);
                          }}
                          className="text-[#888888] hover:text-white underline cursor-pointer"
                        >
                          Cambiar correo
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorMessage(null);
                            try {
                              const response = await fetch('/api/auth/send-verification-code', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ email: email.trim().toLowerCase(), name: fullName.trim() }),
                              });
                              const data = await response.json().catch(() => null);
                              if (!response.ok || !data?.success) {
                                setErrorMessage(data?.detail || 'No se pudo reenviar el código.');
                                return;
                              }
                              setVerificationCode('');
                              setSuccessMessage('Nuevo código enviado a tu correo.');
                            } catch {
                              setErrorMessage('No se pudo reenviar el código.');
                            }
                          }}
                          className="text-[#00FF85] hover:underline cursor-pointer"
                        >
                          Reenviar código
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={isLoading || verificationCode.length !== 6}
                        className="w-full py-3 bg-[#00FF85] hover:bg-[#33ff9e] text-black font-mono text-xs font-bold uppercase tracking-wider rounded-[3.6px] transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isLoading ? 'Verificando...' : 'Verificar Correo y Crear Cuenta'}
                      </button>
                    </div>
                  ) : (
                  <>
                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Nombre Completo
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        placeholder=""
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-3 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Correo Electrónico
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder=""
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-3 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Contraseña
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        placeholder=""
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-10 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {password && (
                      <div className="space-y-1 pt-1">
                        <div className="flex gap-1 h-1">
                          {[1, 2, 3, 4].map((step) => (
                            <div
                              key={step}
                              className={`flex-1 rounded-[1px] transition-all duration-300 ${
                                passwordScore >= step
                                  ? passwordScore >= 3
                                    ? 'bg-white'
                                    : passwordScore === 2
                                    ? 'bg-[#888]'
                                    : 'bg-[#444]'
                                  : 'bg-[#222]'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex justify-between font-mono text-[9px] text-[#666]">
                          <span>Seguridad</span>
                          <span>
                            {passwordScore <= 1 && 'Débil'}
                            {passwordScore === 2 && 'Media'}
                            {passwordScore >= 3 && 'Fuerte'}
                          </span>
                        </div>
                      </div>
                    )}
                        {/* Checklist en tiempo real de requisitos de contraseña */}
                        <div className="grid grid-cols-2 gap-1.5 pt-1.5 font-mono text-[10px]">
                          {[
                            { ok: password.length > 8, label: 'Más de 8 caracteres' },
                            { ok: /[A-Z]/.test(password), label: '1 letra mayúscula' },
                            { ok: (password.match(/\d/g) || []).length >= 3, label: '3 números' },
                            { ok: /[^A-Za-z0-9]/.test(password), label: '1 carácter especial' },
                          ].map((rule, idx) => (
                            <div
                              key={idx}
                              className={`flex items-center gap-1.5 transition-colors ${
                                rule.ok ? 'text-[#00FF85] font-bold' : 'text-[#777777]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] border ${
                                  rule.ok
                                    ? 'bg-[#00FF85]/20 border-[#00FF85] text-[#00FF85]'
                                    : 'border-[#333333] text-transparent'
                                }`}
                              >
                                ✓
                              </span>
                              <span>{rule.label}</span>
                            </div>
                          ))}
                        </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Confirmar Contraseña
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        placeholder=""
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-10 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] hover:text-white cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-3 py-3 px-4 rounded-[3.6px] bg-white hover:bg-[#e0e0e0] text-black font-mono text-xs uppercase tracking-wider font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Creando cuenta en base de datos...</span>
                      </>
                    ) : (
                      <>
                        <span>Registrarse</span>
                        <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                      </>
                    )}
                  </button>
                  </>
                  )}
                </form>
              )}

              {/* 2. INICIAR SESIÓN (LIMPIO, SIN RECUPERACIÓN DE CONTRASEÑA) */}
              {mode === 'login' && (
                <form onSubmit={handleTraditionalLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Correo Electrónico
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder=""
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-3 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-mono text-[11px] text-[#8a8a8a] uppercase tracking-wider">
                      Contraseña
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#666] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        placeholder=""
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-[#141414] border border-[#2e2e2e] focus:border-white focus:ring-1 focus:ring-white rounded-[3.6px] pl-9 pr-10 py-2.5 text-sm font-sans text-white placeholder-[#555] transition-all outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 font-mono text-xs text-[#8a8a8a]">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-3.5 h-3.5 rounded bg-[#181818] border border-[#333] text-white focus:ring-0 cursor-pointer"
                      />
                      <span>Recordar sesión</span>
                    </label>

                    <button
                      type="button"
                      onClick={handleOlvidoPasswordClick}
                      className="text-neutral-400 hover:text-white transition-colors cursor-pointer underline text-[11px]"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-2 py-3 px-4 rounded-[3.6px] bg-white hover:bg-[#e0e0e0] text-black font-mono text-xs uppercase tracking-wider font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Verificando credenciales...</span>
                      </>
                    ) : (
                      <>
                        <span>Iniciar Sesión</span>
                        <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>

            {/* Footer Security Badges */}
            <div className="mt-6 pt-4 border-t border-[#222] flex items-center justify-between font-mono text-[10px] text-[#555]">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#888]" />
                <span>AES-256-GCM SSL</span>
              </div>
              <span>VOTALITY // ADMIN CLOUD</span>
            </div>
          </div>
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-20 border-t border-[#1f1f1f] py-4 text-center font-mono text-[11px] text-[#555]">
        <span>VOTALITY &copy; 2026 // PLATAFORMA DE GESTIÓN TERRITORIAL EN LA NUBE</span>
      </footer>

      {/* Card Flotante (Modal centrado con fondo difuminado) para Código y Cambio de Contraseña */}
      <ModalRecuperarClave
        isOpen={mostrarModalRecuperacion}
        onClose={() => {
          setMostrarModalRecuperacion(false);
          setInitialCodigo('');
          setRecuperarEmail('');
          try {
            navigate('/login', { replace: true });
          } catch {
            window.history.replaceState({}, document.title, '/login');
          }
        }}
        email={recuperarEmail}
        initialCodigo={initialCodigo}
        onSuccess={(updatedEmail) => {
          setMostrarModalRecuperacion(false);
          setInitialCodigo('');
          setRecuperarEmail('');
          setMode('login');
          if (updatedEmail) setEmail(updatedEmail);
          setPassword('');
          setSuccessMessage('✓ Contraseña actualizada correctamente. Inicia sesión a continuación con tu nueva contraseña.');
          setErrorMessage(null);
          try {
            navigate('/login', { replace: true });
          } catch {
            window.history.replaceState({}, document.title, '/login');
          }
        }}
      />
    </div>
  );
};

export const AdminCloudAuth = AuthPage;
