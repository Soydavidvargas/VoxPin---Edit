/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, Suspense, lazy } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { SkeletonProvider } from './context/SkeletonContext';
import type { UserSession } from './components/auth/AuthPage';
import {
  CampaignPlanTier,
  CAMPAIGN_PLAN_TIERS,
} from './components/landing/CampaignPlansModal';
import { ThreeBackground } from './components/ThreeBackground';
import { PageLoader } from './components/PageLoader';
import { CheckCircle2 } from 'lucide-react';

// Code-Splitting por página: Carga bajo demanda de JavaScript para optimizar First Contentful Paint
const LandingPage = lazy(() =>
  import('./components/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const AuthPage = lazy(() =>
  import('./components/auth/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const VotalityDashboard = lazy(() =>
  import('./components/votality/VotalityDashboard').then((m) => ({ default: m.VotalityDashboard }))
);
const VotalityJoinPage = lazy(() =>
  import('./components/votality/VotalityJoinPage').then((m) => ({ default: m.VotalityJoinPage }))
);
const CheckoutPage = lazy(() =>
  import('./components/checkout/CheckoutPage').then((m) => ({ default: m.CheckoutPage }))
);
const TermsPage = lazy(() =>
  import('./components/legal/TermsPage').then((m) => ({ default: m.TermsPage }))
);

/**
 * Componente de Protección de Rutas:
 * Asegura que el panel del Mapa SIG Web sea accesible ÚNICAMENTE para roles de Administrador / Director.
 * La operación de campo (ENCUESTADOR) se delega exclusivamente a la App Móvil Android.
 */
function RutaProtegida({
  user,
  onLogout,
  children,
}: {
  user: UserSession | null;
  onLogout: () => void;
  children: React.ReactElement;
}) {
  if (!user) {
    const panel = new URLSearchParams(window.location.search).get('panel');
    return <Navigate to={panel === 'formularios' || panel === 'estadisticas' ? '/login?panel=' + panel : '/login'} replace />;
  }
  const roleUpper = (user.role || '').toUpperCase();
  if (roleUpper === 'ENCUESTADOR') {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6 font-mono">
        <div className="max-w-md w-full bg-[#0a0a0a] border border-white/30 rounded-sm p-8 text-center space-y-5 shadow-2xl">
          <div className="text-xs uppercase tracking-widest text-[#00FF85] font-bold">
            SEPARACIÓN DE ROLES // VOTALITY CLOUD
          </div>
          <h1 className="text-xl font-bold uppercase tracking-wider">
            Panel Web Exclusivo para Administradores
          </h1>
          <p className="text-xs text-[#aaaaaa] font-sans leading-relaxed">
            Tu cuenta tiene perfil de <strong className="text-white">Encuestador de Campo</strong>. La captura territorial y operación offline se realiza exclusivamente desde la <strong className="text-white">Aplicación Móvil Android de Votality</strong>, la cual sincroniza por lotes hacia la nube.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 px-4 bg-white hover:bg-[#e5e5e5] text-black text-xs font-bold uppercase tracking-wider rounded-sm cursor-pointer transition-colors"
          >
            Cerrar sesión y volver al inicio
          </button>
        </div>
      </div>
    );
  }
  return children;
}

/**
 * Envoltorio para vistas de Autenticación (/login, /registro, /auth)
 */
function AuthWrapper({
  mode,
  onLoginSuccess,
  onRegisterSuccess,
}: {
  mode: 'login' | 'register';
  onLoginSuccess: (user: UserSession) => void;
  onRegisterSuccess: (user: UserSession, selectedPlan?: CampaignPlanTier | null) => void;
}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const planCode = searchParams.get('plan') || searchParams.get('tipo_plan');
  const selectedPlan = planCode
    ? CAMPAIGN_PLAN_TIERS.find(
      (p) =>
        p.codigo.toLowerCase() === planCode.toLowerCase() ||
        p.id.toLowerCase() === planCode.toLowerCase()
    ) || null
    : null;

  return (
    <>
      <ThreeBackground />
      <AuthPage
        initialMode={mode}
        selectedPlan={selectedPlan}
        onBackToLanding={() => navigate('/')}
        onLoginSuccess={onLoginSuccess}
        onRegisterSuccess={onRegisterSuccess}
      />
    </>
  );
}

/**
 * Envoltorio para el flujo de Invitación a Encuestadores (/unirse/:token)
 */
function JoinWrapper({
  onJoined,
}: {
  onJoined: (encuestador: {
    id: string;
    name: string;
    username: string;
    sessionToken: string;
    role: string;
  }) => void;
}) {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  if (!token) {
    return <Navigate to="/" replace />;
  }

  return (
    <VotalityJoinPage
      token={token}
      onJoined={onJoined}
      onBackToHome={() => navigate('/')}
    />
  );
}

/**
 * Envoltorio para la vista de Checkout / Pago (/pago, /checkout)
 */
function CheckoutWrapper({
  user,
  onContinueToWorkspace,
  onBackToLanding,
}: {
  user: UserSession | null;
  onContinueToWorkspace: (updatedUser?: Partial<UserSession>) => void;
  onBackToLanding: () => void;
}) {
  const [searchParams] = useSearchParams();
  const planCode = searchParams.get('plan') || searchParams.get('tipo_plan') || 'comunal';
  const selectedPlan = planCode
    ? CAMPAIGN_PLAN_TIERS.find(
      (p) =>
        p.codigo.toLowerCase() === planCode.toLowerCase() ||
        p.id.toLowerCase() === planCode.toLowerCase()
    ) || null
    : null;

  return (
    <CheckoutPage
      user={user}
      selectedPlan={selectedPlan}
      planCode={planCode}
      onContinueToWorkspace={onContinueToWorkspace}
      onBackToLanding={onBackToLanding}
    />
  );
}

const SESSION_STORAGE_KEY = 'votality_user';

function saveSession(user: UserSession | null) {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem('voxpin_user');
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    if (user) {
      const storage = user.rememberSession === false ? sessionStorage : localStorage;
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(user));
    }
  } catch {
    // La sesión actual sigue disponible mientras la página esté abierta.
  }
}

function AppRoutes() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Interceptar carga inicial con parámetros de recuperación de contraseña:
  // Si contiene ?reset=1, ?codigo=..., ?token=... o ?email=..., NO redirigir a LandingPage,
  // sino mantener activa la vista de autenticación AdminCloudAuth.
  const hasRecoveryParams = Boolean(
    searchParams.get('reset') === '1' ||
    searchParams.get('codigo') ||
    searchParams.get('token') ||
    (searchParams.get('email') && (searchParams.get('codigo') || searchParams.get('token') || searchParams.get('reset'))) ||
    (typeof window !== 'undefined' && (window.location.hash.includes('recuperar') || window.location.search.includes('reset=1') || window.location.search.includes('codigo=')))
  );

  const [currentUser, setCurrentUser] = useState<UserSession | null>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_STORAGE_KEY) ||
        localStorage.getItem(SESSION_STORAGE_KEY) || localStorage.getItem('voxpin_user');
      const session = saved ? JSON.parse(saved) as UserSession : null;
      return session?.token ? session : null;
    } catch {
      return null;
    }
  });
  const [checkingSession, setCheckingSession] = useState(Boolean(currentUser));
  const sessionToken = currentUser?.token;

  useEffect(() => {
    if (!sessionToken) return;
    const controller = new AbortController();
    let revision = 0;
    const refresh = async () => {
      const request = ++revision;
      try {
        const response = await fetch('/api/v1/auth/session/', {
          headers: { Authorization: 'Token ' + sessionToken },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (controller.signal.aborted || request !== revision) return;
        if (response.status === 401) {
          saveSession(null);
          setCurrentUser(null);
        } else if (response.ok) {
          const data = await response.json();
          if (data?.user?.id && !controller.signal.aborted && request === revision) {
            setCurrentUser((current) => {
              if (!current || current.token !== sessionToken) return current;
              const user = { ...current, ...data.user };
              saveSession(user);
              return user;
            });
          }
        }
      } catch {
        // Conserva la sesión local cuando el servidor esté temporalmente indisponible.
      } finally {
        if (!controller.signal.aborted && request === revision) setCheckingSession(false);
      }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
    };
  }, [sessionToken]);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string, duration = 4000) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), duration);
  };

  const handleLoginSuccess = (user: UserSession) => {
    setCurrentUser(user);
    saveSession(user);
    showToast(`¡Bienvenido de vuelta, ${user.name}!`);
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const planParam = params?.get('plan') || params?.get('tipo_plan');
    const redirectParam = params?.get('redirect');
    if ((redirectParam === 'pago' || planParam) && planParam?.toLowerCase() !== 'free') {
      navigate('/pago?plan=' + encodeURIComponent((planParam || 'premium').toLowerCase()));
    } else {
      const panel = params?.get('panel');
      navigate(panel === 'formularios' || panel === 'estadisticas' ? '/mapa?panel=' + panel : '/mapa');
    }
  };

  const handleRegisterSuccess = (user: UserSession, plan?: CampaignPlanTier | null) => {
    setCurrentUser(user);
    saveSession(user);
    const requestedPlan = (searchParams.get('plan') || searchParams.get('tipo_plan') || '').toUpperCase();
    const paidPlan = plan?.codigo || (requestedPlan === 'PREMIUM' ? requestedPlan : undefined);
    if (paidPlan && paidPlan.toUpperCase() !== 'FREE') {
      showToast('¡Cuenta creada con éxito, ' + user.name + '!');
      navigate('/pago?plan=' + encodeURIComponent(paidPlan.toLowerCase()));
    } else {
      showToast('¡Bienvenido a Votality, ' + user.name + '! Tu mesa de trabajo está lista.');
      navigate('/mapa');
    }
  };

  const handleInterviewerJoined = (encuestador: {
    id: string;
    name: string;
    username: string;
    sessionToken: string;
    role: string;
    projectName?: string;
    campaignName?: string;
    director?: string;
  }) => {
    const projName = encuestador.projectName || encuestador.campaignName || 'tu campaña';
    showToast(
      `Registro confirmado para ${encuestador.name} (${projName}). Continúa la captura en campo desde la App Móvil Android de Votality.`,
      6000
    );
    navigate('/');
  };

  const handleLogout = () => {
    if (currentUser?.token) {
      void fetch('/api/v1/auth/logout/', {
        method: 'POST',
        headers: { Authorization: 'Token ' + currentUser.token },
      }).catch(() => {});
    }
    setCurrentUser(null);
    saveSession(null);
    showToast('Has cerrado sesión correctamente.', 3000);
    navigate('/');
  };

  const handleUpdateProjectName = (name: string) => {
    if (!currentUser) return;
    const updatedUser = { ...currentUser, projectName: name, proyecto_nombre: name };
    setCurrentUser(updatedUser);
    saveSession(updatedUser);
  };

  if (checkingSession) return <PageLoader />;

  return (
    <>
      {/* Toast flotante global */}
      {toastMessage && (
        <div className="fixed top-20 right-4 z-50 bg-[#121212] border border-white/30 text-white px-4 py-2.5 rounded-[3.6px] font-mono text-xs flex items-center gap-2.5 shadow-[0_4px_20px_rgba(0,0,0,0.8)] animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-white" />
          <span>{toastMessage}</span>
        </div>
      )}

      <Suspense fallback={<PageLoader minDurationMs={300} />}>
        <Routes>
          {/* Entrada principal: Si la URL trae parámetros de recuperación (?reset=1, ?codigo, ?email), no va a la landing, carga AdminCloudAuth */}
          <Route
            path="/"
            element={
              hasRecoveryParams ? (
                <AuthWrapper
                  mode="login"
                  onLoginSuccess={handleLoginSuccess}
                  onRegisterSuccess={handleRegisterSuccess}
                />
              ) : (
                <LandingPage
                  currentUser={currentUser}
                  onOpenAuth={(mode) => navigate(mode === 'register' ? '/registro' : '/login')}
                  onSelectBasicPlan={() => navigate('/registro?plan=free&rol=director_free')}
                  onSelectCampaignPlan={(plan) => {
                    const code = plan.codigo.toLowerCase();
                    if (currentUser) {
                      navigate(`/pago?plan=${code}&rol=director_campana`);
                    } else {
                      navigate(`/login?plan=${code}&redirect=pago`);
                    }
                  }}
                  onSelectPremiumPlan={() => {
                    if (currentUser) {
                      navigate('/pago?plan=premium&rol=director_campana');
                    } else {
                      navigate('/login?plan=premium&redirect=pago');
                    }
                  }}
                  onOpenWorkspace={() => navigate('/mapa')}
                  onLogout={handleLogout}
                  onInterviewerJoined={handleInterviewerJoined}
                />
              )
            }
          />

          {/* Rutas dedicadas de recuperación */}
          <Route
            path="/recuperar"
            element={
              <AuthWrapper
                mode="login"
                onLoginSuccess={handleLoginSuccess}
                onRegisterSuccess={handleRegisterSuccess}
              />
            }
          />
          <Route
            path="/cambiar-contrasena"
            element={
              <AuthWrapper
                mode="login"
                onLoginSuccess={handleLoginSuccess}
                onRegisterSuccess={handleRegisterSuccess}
              />
            }
          />

          {/* Autenticación */}
          <Route
            path="/login"
            element={
              <AuthWrapper
                mode="login"
                onLoginSuccess={handleLoginSuccess}
                onRegisterSuccess={handleRegisterSuccess}
              />
            }
          />
          <Route
            path="/registro"
            element={
              <AuthWrapper
                mode="register"
                onLoginSuccess={handleLoginSuccess}
                onRegisterSuccess={handleRegisterSuccess}
              />
            }
          />
          <Route
            path="/auth"
            element={
              <AuthWrapper
                mode="login"
                onLoginSuccess={handleLoginSuccess}
                onRegisterSuccess={handleRegisterSuccess}
              />
            }
          />

          {/* Flujo de invitación para encuestadores */}
          <Route
            path="/unirse/:token"
            element={<JoinWrapper onJoined={handleInterviewerJoined} />}
          />

          {/* Aplicativo interno / Mapa SIG (Ruta Protegida: Solo Administrador / Director) */}
          <Route
            path="/mapa"
            element={
              <RutaProtegida user={currentUser} onLogout={handleLogout}>
                <VotalityDashboard
                  currentUser={currentUser}
                  onLogout={handleLogout}
                  onNavigateToJoin={(tok) => navigate(`/unirse/${tok}`)}
                  onUpdateProjectName={handleUpdateProjectName}
                  onNavigateToLanding={() => navigate('/')}
                />
              </RutaProtegida>
            }
          />
          <Route path="/dashboard" element={<Navigate to="/mapa" replace />} />
          <Route path="/app" element={<Navigate to="/mapa" replace />} />

          {/* Pantalla de Checkout / Pago */}
          <Route
            path="/pago"
            element={
              <CheckoutWrapper
                user={currentUser}
                onContinueToWorkspace={(updatedUser) => {
                  if (!currentUser || !updatedUser) return;
                  const user = { ...currentUser, ...updatedUser };
                  setCurrentUser(user);
                  saveSession(user);
                  showToast('Tu pago fue confirmado.');
                  navigate('/mapa');
                }}

                onBackToLanding={() => navigate('/')}
              />
            }
          />
          <Route path="/checkout" element={<Navigate to={"/pago" + window.location.search} replace />} />

          {/* Términos y Condiciones, Suscripciones y Políticas */}
          <Route path="/terminos" element={<TermsPage />} />
          <Route path="/terminos-y-condiciones" element={<Navigate to="/terminos" replace />} />
          <Route path="/politicas" element={<Navigate to="/terminos" replace />} />

          {/* Redirección por defecto ante rutas desconocidas */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}

export default function App() {
  return (
    <SkeletonProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SkeletonProvider>
  );
}
