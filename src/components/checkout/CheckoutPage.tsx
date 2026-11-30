import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ShieldCheck,
  ArrowRight,
  CreditCard,
  Lock,
  Crown,
  Building2,
  Smartphone,
  CheckCircle2,
  Loader2,
  Clock,
  AlertTriangle,
  X,
  ShieldAlert,
} from 'lucide-react';
import { type CampaignPlanTier, CAMPAIGN_PLAN_TIERS, PREMIUM_PRICE } from '../../data/planCatalog';
import { PLAN_CONFIGS } from '../../types/votality';
import { UserSession } from '../auth/AuthPage';
import type { WompiTransactionRecord } from '../../server/wompiPlugin';

interface CheckoutPageProps {
  user?: UserSession | null;
  planCode: string;
  selectedPlan?: CampaignPlanTier | null;
  onContinueToWorkspace: (updatedUser?: Partial<UserSession>) => void;
  onBackToLanding: () => void;
}

type PaymentMethodType = 'pse' | 'card' | 'wallet';

interface Agreements {
  simulated: boolean;
  acceptance_token: string;
  accept_personal_auth: string;
  permalink: string;
  personal_data_permalink: string;
}

interface PaymentResult {
  transaction: WompiTransactionRecord;
  user?: Partial<UserSession>;
}

interface Bank {
  code: string;
  name: string;
}

class CheckoutError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function paymentRequest<T>(token: string, path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/wompi/' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: 'Token ' + token },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    throw new CheckoutError(response.status, result?.detail || 'No se pudo comunicar con la pasarela de pagos.');
  }
  return result;
}

function getReference(storageKey: string) {
  try {
    return sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function rememberReference(storageKey: string, reference: string | null) {
  try {
    if (reference) sessionStorage.setItem(storageKey, reference);
    else sessionStorage.removeItem(storageKey);
  } catch {
    // El servidor conserva las órdenes pendientes aunque el navegador bloquee el almacenamiento.
  }
}

export const CheckoutPage: React.FC<CheckoutPageProps> = ({
  user,
  planCode,
  selectedPlan,
  onContinueToWorkspace,
  onBackToLanding,
}) => {
  const requestedPlan = planCode.toUpperCase();
  const isAddon = requestedPlan === 'ADDON_1000';
  const activePlan = isAddon
    ? { codigo: 'ADDON_1000', nombre: 'Paquete adicional de 1.000 pines', precio: '$350.000 COP', limitePines: 1000, limiteEncuestadores: 0 }
    : requestedPlan === 'PREMIUM'
      ? { codigo: 'PREMIUM', nombre: 'Plan Premium', precio: PREMIUM_PRICE, limitePines: PLAN_CONFIGS.premium.maxPins, limiteEncuestadores: PLAN_CONFIGS.premium.maxInterviewers }
      : selectedPlan || CAMPAIGN_PLAN_TIERS.find((plan) => plan.codigo === requestedPlan);
  const targetPlanCode = activePlan?.codigo || '';
  const token = user?.token;
  const storageKey = 'votality_checkout_' + (user?.id || '') + '_' + targetPlanCode;

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('pse');
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bank, setBank] = useState('');
  const [docType, setDocType] = useState('CC');
  const [docNumber, setDocNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState(user?.phone || '');
  const [receiverName, setReceiverName] = useState(user?.name || '');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState(user?.name || '');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [agreements, setAgreements] = useState<Agreements | null>(null);
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [acceptedDataUse, setAcceptedDataUse] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRestoringPayment, setIsRestoringPayment] = useState(true);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [pendingReference, setPendingReference] = useState<string | null>(null);
  const [initializationAttempt, setInitializationAttempt] = useState(0);
  const processingRef = useRef(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmCountdown, setConfirmCountdown] = useState(5);

  useEffect(() => {
    if (!showConfirmModal) return;
    setConfirmCountdown(5);
    const timer = window.setInterval(() => {
      setConfirmCountdown((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showConfirmModal]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setAgreements(null);
    setAcceptedPolicy(false);
    setAcceptedDataUse(false);
    setPaymentError(null);
    paymentRequest<Agreements>(token, 'acceptance-token', { signal: controller.signal })
      .then(setAgreements)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setPaymentError(error.message);
      });
    return () => controller.abort();
  }, [token, initializationAttempt]);

  useEffect(() => {
    if (!token || paymentMethod !== 'pse' || banks.length > 0) return;
    const controller = new AbortController();
    setBankError(null);
    paymentRequest<{ institutions: Bank[] }>(token, 'pse/institutions', { signal: controller.signal })
      .then(({ institutions }) => {
        setBanks(institutions);
        if (institutions.length === 1) setBank(institutions[0].code);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setBankError(error.message);
      });
    return () => controller.abort();
  }, [token, paymentMethod, banks.length, initializationAttempt]);

  useEffect(() => {
    if (!token || !targetPlanCode) return;
    const controller = new AbortController();
    const storedReference = getReference(storageKey);
    setResult(null);
    setPendingReference(null);
    setIsRestoringPayment(true);
    if (storedReference) {
      setPendingReference(storedReference);
      setIsRestoringPayment(false);
      return;
    }

    paymentRequest<{ transactions: WompiTransactionRecord[] }>(token, 'transactions', { signal: controller.signal })
      .then(({ transactions }) => {
        const pending = transactions.find((item) => item.planCode === targetPlanCode && item.status === 'PENDING');
        if (pending && !controller.signal.aborted) {
          setResult({ transaction: pending });
          setPendingReference(pending.reference);
          rememberReference(storageKey, pending.reference);
        }
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setPaymentError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsRestoringPayment(false);
      });
    return () => controller.abort();
  }, [token, targetPlanCode, storageKey]);

  useEffect(() => {
    if (!token || !pendingReference) return;
    const controller = new AbortController();
    let timer: number | undefined;

    const poll = async () => {
      try {
        const outcome = await paymentRequest<PaymentResult>(
          token, 'transactions?reference=' + encodeURIComponent(pendingReference), { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setResult(outcome);
        setPaymentError(null);
        if (outcome.transaction.status !== 'PENDING') {
          setPendingReference(null);
          if (outcome.transaction.status !== 'APPROVED') rememberReference(storageKey, null);
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof CheckoutError && error.status === 404) {
          setPendingReference(null);
          setPaymentError('La operación aún no figura en Wompi. Puedes reintentar con la misma referencia.');
          return;
        }
        setPaymentError(error instanceof Error ? error.message : 'No se pudo actualizar el estado del pago.');
      }
      timer = window.setTimeout(poll, 4000);
    };

    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [token, pendingReference, storageKey]);

  const isPaidSuccess = result?.transaction.status === 'APPROVED' && Boolean(result.user);
  const isAwaitingPayment = Boolean(pendingReference);
  const addonUnavailable = isAddon && (
    !['PREMIUM', ...CAMPAIGN_PLAN_TIERS.map((plan) => plan.codigo)].includes(user?.planTier || '') ||
    (user?.addonPacks || 0) >= 3
  );
  const transactionError = result && !isPaidSuccess && result.transaction.status !== 'PENDING'
    ? result.transaction.statusMessage || 'El pago no fue aprobado. Puedes revisar tus datos e intentar de nuevo.'
    : null;
  const paymentBlocked = isProcessing || isRestoringPayment || isAwaitingPayment || Boolean(isPaidSuccess) || addonUnavailable;

  const handleProcessPayment = async () => {
    if (!token || !agreements || !acceptedPolicy || !acceptedDataUse || !targetPlanCode || processingRef.current) return;
    processingRef.current = true;
    setIsProcessing(true);
    setPaymentError(null);
    setResult(null);
    let reference: string | null = null;

    try {
      let cardToken: string | undefined;
      if (paymentMethod === 'card') {
        const [expMonth = '', expYear = ''] = cardExpiry.split('/').map((part) => part.trim());
        const tokenized = await paymentRequest<{ token: string }>(token, 'tokenize-card', {
          method: 'POST',
          body: JSON.stringify({
            number: cardNumber, cvc: cardCvc, exp_month: expMonth.padStart(2, '0'),
            exp_year: expYear.slice(-2), card_holder: cardHolder,
          }),
        });
        cardToken = tokenized.token;
        setCardNumber('');
        setCardCvc('');
      }

      reference = getReference(storageKey) || 'VOT-' + globalThis.crypto.randomUUID();
      rememberReference(storageKey, reference);
      const outcome = await paymentRequest<PaymentResult>(token, 'transactions', {
        method: 'POST',
        body: JSON.stringify({
          planCode: targetPlanCode,
          paymentMethod: paymentMethod === 'card' ? 'CARD' : paymentMethod === 'wallet' ? 'NEQUI' : 'PSE',
          idempotencyKey: reference,
          acceptanceToken: agreements.acceptance_token,
          personalDataToken: agreements.accept_personal_auth,
          cardToken, phoneNumber, docNumber, docType, bankCode: bank, fullName: receiverName,
        }),
      });
      setResult(outcome);
      if (outcome.transaction.status === 'PENDING') {
        rememberReference(storageKey, outcome.transaction.reference);
        setPendingReference(outcome.transaction.reference);
      } else if (outcome.transaction.status !== 'APPROVED') {
        rememberReference(storageKey, null);
      }
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'Error procesando el pago con Wompi.');
      if (reference && (!(error instanceof CheckoutError) || error.status >= 500)) {
        setPendingReference(reference);
      }
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
    }
  };

  if (!activePlan || !user || !token || user.role === 'ENCUESTADOR') {
    const canSignIn = activePlan && user?.role !== 'ENCUESTADOR';
    const selectedPlanParam = encodeURIComponent(targetPlanCode.toLowerCase());
    return (
      <main className="min-h-screen bg-[#0a0a0a] text-white px-6 py-16">
        <div className="mx-auto max-w-lg space-y-5 rounded border border-[#333] bg-[#121212] p-6">
          <h1 className="text-xl font-bold">{canSignIn ? 'Inicia sesión para pagar' : 'Pago no disponible'}</h1>
          <p className="text-sm text-[#ccc]">
            {!activePlan ? 'Selecciona un plan válido para continuar.' : canSignIn
              ? 'Entra a tu cuenta de Votality para que el pago se aplique a tu espacio de trabajo.'
              : 'Las cuentas de encuestador no pueden comprar licencias.'}
          </p>
          <div className="flex flex-wrap gap-4 text-sm">
            {canSignIn && <Link className="text-[#FBBF24] underline" to={'/login?plan=' + selectedPlanParam}>Iniciar sesión</Link>}
            {canSignIn && !isAddon && !user && <Link className="text-[#FBBF24] underline" to={'/registro?plan=' + selectedPlanParam}>Crear cuenta</Link>}
            <button type="button" onClick={onBackToLanding}>Volver</button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#0a0a0a] text-white font-sans selection:bg-white selection:text-black flex flex-col justify-between">
      {/* Top Navigation */}
      <header className="relative z-20 border-b border-[#1f1f1f] bg-[#0c0c0c]/80 backdrop-blur-md px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToLanding}
              disabled={isProcessing}
              className="p-1.5 rounded-[3.6px] border border-[#262626] hover:border-white text-[#888888] hover:text-white transition-colors cursor-pointer"
              title="Volver"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm tracking-widest font-bold text-white">VOTALITY</span>
              <span className="text-[#333]">/</span>
              <span className="font-mono text-xs text-[#888] uppercase tracking-wider">
                MÉTODOS DE PAGO // SUSCRIPCIÓN
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#00FF85] animate-pulse" />
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#aaaaaa]">
              Pasarela de Pago Segura
            </span>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 max-w-4xl w-full mx-auto px-4 py-8 sm:py-12 flex-1 flex flex-col justify-center">
        <div className="bg-[#121212] border border-[#262626] rounded-[3.6px] p-6 sm:p-8 shadow-2xl space-y-6">
          
          {/* Status Header */}
          <div className="border-b border-[#222222] pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-[#D4AF37] uppercase tracking-wider font-bold mb-1">
                <Crown className="w-4 h-4 text-[#D4AF37]" />
                <span>PAGO DE LICENCIA // SUSCRIPCIÓN PROFESIONAL</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold font-sans tracking-tight text-white">
                Métodos de Pago Oficiales
              </h1>
              <p className="text-xs font-mono text-[#888888] mt-1">
                Conectado como {user.name} ({user.email})
              </p>
            </div>

            <div className="shrink-0 p-3 bg-[#171717] border border-[#2e2e2e] rounded-sm text-right">
              <span className="text-[10px] font-mono uppercase text-[#888888] block">Total a Pagar</span>
              <span className="text-xl sm:text-2xl font-black font-mono text-[#D4AF37]">
                {activePlan.precio}
              </span>
            </div>
          </div>

          <section aria-labelledby="checkout-plan-heading" className="space-y-2 rounded-lg border border-neutral-700 bg-neutral-900 p-4 text-sm text-neutral-200 sm:p-5">
            <h2 id="checkout-plan-heading" className="text-lg font-semibold text-white">{activePlan.nombre}</h2>
            {isAddon ? (
              <p>Pago único para agregar 1.000 lugares al mapa.</p>
            ) : (
              <>
                <p>{requestedPlan === 'PREMIUM' ? 'Acceso por un mes. Puedes renovar desde tu cuenta.' : 'Un solo pago por 6 meses.'}</p>
                <ul role="list" className="space-y-1">
                  <li>Hasta {activePlan.limiteEncuestadores} encuestadores</li>
                  <li>Hasta {activePlan.limitePines.toLocaleString('es-CO')} lugares en el mapa</li>
                  <li>Estadísticas y descarga en PDF y Excel</li>
                </ul>
              </>
            )}
          </section>

          {/* Selector de Métodos de Pago */}
          <div className="space-y-4">
            <label className="text-xs font-mono uppercase tracking-wider text-[#aaaaaa] font-bold block">
              Seleccione su medio de pago:
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Opción 1: PSE */}
              <button
                type="button"
                disabled={paymentBlocked}
                onClick={() => setPaymentMethod('pse')}
                className={`p-3.5 rounded-sm border text-left font-mono transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  paymentMethod === 'pse'
                    ? 'bg-[#1f1908] border-[#D4AF37] text-white shadow-[0_0_15px_rgba(212,175,55,0.2)]'
                    : 'bg-[#141414] border-[#292929] text-[#888888] hover:border-[#444444] hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Building2 className={`w-5 h-5 ${paymentMethod === 'pse' ? 'text-[#D4AF37]' : 'text-[#888888]'}`} />
                  {paymentMethod === 'pse' && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
                </div>
                <div>
                  <div className="text-xs font-bold text-white uppercase">PSE Bancos</div>
                  <div className="text-[10px] text-[#888888]">Débito bancario en línea</div>
                </div>
              </button>

              {/* Opción 2: Tarjeta de Crédito */}
              <button
                type="button"
                disabled={paymentBlocked}
                onClick={() => setPaymentMethod('card')}
                className={`p-3.5 rounded-sm border text-left font-mono transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  paymentMethod === 'card'
                    ? 'bg-[#1f1908] border-[#D4AF37] text-white shadow-[0_0_15px_rgba(212,175,55,0.2)]'
                    : 'bg-[#141414] border-[#292929] text-[#888888] hover:border-[#444444] hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <CreditCard className={`w-5 h-5 ${paymentMethod === 'card' ? 'text-[#D4AF37]' : 'text-[#888888]'}`} />
                  {paymentMethod === 'card' && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
                </div>
                <div>
                  <div className="text-xs font-bold text-white uppercase">Tarjeta Débito/Crédito</div>
                  <div className="text-[10px] text-[#888888]">Visa, Mastercard, Amex</div>
                </div>
              </button>

              {/* Opción 3: Nequi */}
              <button
                type="button"
                disabled={paymentBlocked}
                onClick={() => setPaymentMethod('wallet')}
                className={`p-3.5 rounded-sm border text-left font-mono transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  paymentMethod === 'wallet'
                    ? 'bg-[#1f1908] border-[#D4AF37] text-white shadow-[0_0_15px_rgba(212,175,55,0.2)]'
                    : 'bg-[#141414] border-[#292929] text-[#888888] hover:border-[#444444] hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Smartphone className={`w-5 h-5 ${paymentMethod === 'wallet' ? 'text-[#D4AF37]' : 'text-[#888888]'}`} />
                  {paymentMethod === 'wallet' && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
                </div>
                <div>
                  <div className="text-xs font-bold text-white uppercase">Nequi</div>
                  <div className="text-[10px] text-[#888888]">Notificación push al celular</div>
                </div>
              </button>
            </div>

            {/* Formulario según método seleccionado */}
            <fieldset disabled={paymentBlocked} className="min-w-0 p-4 rounded-sm bg-[#0d0d0d] border border-[#262626] space-y-3 font-mono text-xs">
              {paymentMethod === 'pse' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="checkout-bank" className="text-[10px] text-[#888888] uppercase">Entidad financiera</label>
                    <select
                      id="checkout-bank"
                      value={bank}
                      onChange={(e) => setBank(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                    >
                      <option value="">{banks.length ? 'Selecciona tu banco' : 'Bancos no disponibles'}</option>
                      {banks.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="checkout-doc-type" className="text-[10px] text-[#888888] uppercase">Tipo de documento</label>
                    <select
                      id="checkout-doc-type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                    >
                      <option value="CC">Cédula de ciudadanía</option>
                      <option value="CE">Cédula de extranjería</option>
                      <option value="NIT">NIT</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="checkout-doc-number" className="text-[10px] text-[#888888] uppercase">Número de documento</label>
                    <input
                      id="checkout-doc-number"
                      type="text"
                      inputMode="numeric"
                      value={docNumber}
                      onChange={(e) => setDocNumber(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                      placeholder="1098765432"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="checkout-pse-name" className="text-[10px] text-[#888888] uppercase">Nombre del titular</label>
                    <input
                      id="checkout-pse-name"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="checkout-pse-phone" className="text-[10px] text-[#888888] uppercase">Celular del titular</label>
                    <input
                      id="checkout-pse-phone"
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm"
                    />
                  </div>
                  {bankError && (
                    <p className="text-red-300 sm:col-span-2" role="alert">
                      {bankError}{' '}
                      <button type="button" className="underline" onClick={() => setInitializationAttempt((attempt) => attempt + 1)}>
                        Reintentar
                      </button>
                    </p>
                  )}
                </div>
              )}

              {paymentMethod === 'card' && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="checkout-card-number" className="text-[10px] text-[#888888] uppercase">Número de tarjeta</label>
                    <input
                      id="checkout-card-number"
                      type="text"
                      inputMode="numeric"
                      autoComplete="cc-number"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                      placeholder="4532 •••• •••• 4242"
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="col-span-2 sm:col-span-1 space-y-1">
                      <label htmlFor="checkout-card-holder" className="text-[10px] text-[#888888] uppercase">Titular</label>
                      <input
                        id="checkout-card-holder"
                        type="text"
                        autoComplete="cc-name"
                        value={cardHolder}
                        onChange={(e) => setCardHolder(e.target.value)}
                        className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="checkout-card-expiry" className="text-[10px] text-[#888888] uppercase">Vencimiento</label>
                      <input
                        id="checkout-card-expiry"
                        type="text"
                        autoComplete="cc-exp"
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                        placeholder="MM/AA"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="checkout-card-cvc" className="text-[10px] text-[#888888] uppercase">CVC / CVV</label>
                      <input
                        id="checkout-card-cvc"
                        type="password"
                        inputMode="numeric"
                        autoComplete="cc-csc"
                        value={cardCvc}
                        onChange={(e) => setCardCvc(e.target.value)}
                        maxLength={4}
                        className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                        placeholder="•••"
                      />
                    </div>
                  </div>
                </div>
              )}

              {paymentMethod === 'wallet' && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="checkout-nequi-phone" className="text-[10px] text-[#888888] uppercase">Celular de la cuenta Nequi</label>
                    <input
                      id="checkout-nequi-phone"
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full bg-[#171717] border border-[#333333] text-white p-2.5 rounded-sm text-xs focus:border-[#D4AF37] outline-none"
                      placeholder="300 123 4567"
                    />
                  </div>
                  <p className="text-[10px] text-[#888888]">
                    Se enviará una notificación de autorización directa a su aplicación móvil por el valor de{' '}
                    <strong className="text-white">{activePlan?.precio || PREMIUM_PRICE}</strong>.
                  </p>
                </div>
              )}
            </fieldset>
          </div>

          {agreements?.simulated && (
            <p className="text-sm text-amber-300" role="status">
              Modo de demostración. Usa datos de prueba. El pago no genera un cobro.
            </p>
          )}
          {addonUnavailable && !isAwaitingPayment && !isPaidSuccess && (
            <p className="text-sm text-amber-300" role="status">
              Las ampliaciones requieren un plan pago vigente. Puedes comprar hasta tres por cuenta.
            </p>
          )}
          {agreements && !isAwaitingPayment && !isPaidSuccess && !addonUnavailable && (
            <fieldset disabled={isProcessing} className="space-y-3 text-sm text-[#ccc]">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={acceptedPolicy} onChange={(event) => setAcceptedPolicy(event.target.checked)} />
                <span>Acepto los <a className="text-[#FBBF24] underline" href={agreements.permalink} target="_blank" rel="noreferrer">términos de uso de Wompi</a>.</span>
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={acceptedDataUse} onChange={(event) => setAcceptedDataUse(event.target.checked)} />
                <span>Acepto la <a className="text-[#FBBF24] underline" href={agreements.personal_data_permalink} target="_blank" rel="noreferrer">autorización de tratamiento de datos personales de Wompi</a>.</span>
              </label>
            </fieldset>
          )}
          {(paymentError || transactionError) && (
            <div className="space-y-2 rounded border border-red-500/50 bg-red-950/30 p-4 text-sm text-red-200" role="alert">
              <p>{paymentError || transactionError}</p>
              {!agreements && !isAwaitingPayment && (
                <button type="button" className="underline" onClick={() => setInitializationAttempt((attempt) => attempt + 1)}>
                  Volver a cargar la pasarela
                </button>
              )}
            </div>
          )}
          {isAwaitingPayment && (
            <div className="space-y-2 rounded border border-[#D4AF37]/50 bg-[#181305] p-4 text-sm text-[#ccc]" role="status">
              <p className="font-bold text-[#FBBF24]">Pago pendiente de confirmación</p>
              <p>Referencia {pendingReference}</p>
              {result?.transaction.paymentUrl ? (
                <a className="inline-block text-[#FBBF24] underline" href={result.transaction.paymentUrl} target="_blank" rel="noreferrer">
                  Ir al banco para autorizar el pago
                </a>
              ) : result?.transaction.paymentMethod === 'NEQUI' ? (
                <p>Revisa la notificación de autorización en tu aplicación Nequi.</p>
              ) : result?.transaction && !result.transaction.id ? (
                <button
                  type="button"
                  className="text-[#FBBF24] underline"
                  onClick={() => {
                    const method = result.transaction.paymentMethod;
                    setPaymentMethod(method === 'CARD' ? 'card' : method === 'NEQUI' ? 'wallet' : 'pse');
                    setPendingReference(null);
                    setPaymentError('Verifica los datos y reintenta el pago con la misma referencia.');
                  }}
                >
                  Reintentar con esta misma referencia
                </button>
              ) : (
                <p>La página actualizará el estado cuando la pasarela responda.</p>
              )}
            </div>
          )}
          {isPaidSuccess && (
            <div className="p-4 rounded-sm bg-[#0a1a0f] border border-[#00FF85] flex items-center gap-3 animate-in fade-in duration-200" role="status">
              <CheckCircle2 className="w-5 h-5 text-[#00FF85] shrink-0" />
              <div>
                <div className="text-xs font-bold text-white uppercase font-mono">
                  {result?.transaction.simulated ? 'Pago de prueba aprobado' : 'Pago aprobado'}
                </div>
                <div className="text-[11px] text-[#cccccc] font-sans">
                  Tu espacio de trabajo se actualizó. Referencia {result?.transaction.reference}.
                </div>
              </div>
            </div>
          )}

          {/* Action Button to Complete Payment and Go to Workspace / Account Creation */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-[11px] font-mono text-[#777777]">
              <Lock className="w-3.5 h-3.5 text-[#00FF85]" />
              <span>Pago procesado por Wompi</span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isPaidSuccess && result?.user) {
                  rememberReference(storageKey, null);
                  onContinueToWorkspace(result.user);
                } else if (isAddon) {
                  void handleProcessPayment();
                } else {
                  setShowConfirmModal(true);
                }
              }}
              disabled={!isPaidSuccess && (paymentBlocked || !acceptedPolicy || !acceptedDataUse || (paymentMethod === 'pse' && !bank))}
              className="w-full sm:w-auto px-7 py-3.5 rounded-[3.6px] bg-[#D4AF37] hover:bg-[#FBBF24] text-black font-mono text-xs uppercase tracking-wider font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(212,175,55,0.3)] disabled:opacity-50"
            >
              {isProcessing || isRestoringPayment || isAwaitingPayment ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAwaitingPayment ? 'Esperando confirmación' : isRestoringPayment ? 'Consultando pagos' : 'Procesando pago'}</span>
                </>
              ) : isPaidSuccess ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Continuar al mapa</span>
                </>
              ) : (
                <>
                  <span>{isAddon ? 'PAGAR Y AGREGAR PINES' : 'PAGAR Y ACTIVAR EN MI CUENTA'}</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </>
              )}
            </button>
          </div>

        </div>
      </main>

      {/* Modal de Advertencia "¿Está Seguro de Cambiar el Plan?" con 5 segundos de espera */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md select-none font-mono animate-in fade-in duration-150">
          <div role="dialog" aria-modal="true" aria-labelledby="checkout-confirm-title" className="bg-[#0c0c0c] border-2 border-red-500 w-full max-w-lg rounded-sm shadow-[0_0_60px_rgba(239,68,68,0.4)] p-6 space-y-5">
            {/* Header del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-[#222222]">
              <div className="flex items-center gap-2 font-bold text-red-500">
                <AlertTriangle className="w-5 h-5 animate-pulse" />
                <span className="text-sm uppercase tracking-wider">ADVERTENCIA // ¿ESTÁ SEGURO?</span>
              </div>
              <button
                onClick={() => setShowConfirmModal(false)}
                className="p-1 rounded-sm text-[#888888] hover:text-white hover:bg-[#1a1a1a] transition-colors cursor-pointer"
                title="Cancelar y mantener plan actual"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cuerpo de la alerta */}
            <div className="space-y-3 text-xs">
              <p id="checkout-confirm-title" className="text-white font-bold text-sm">
                ¿Está seguro de cambiar su plan actual?
              </p>

              <div className="p-3.5 bg-[#140b0b] border border-red-500/40 rounded-sm space-y-2 text-[#cccccc] leading-relaxed">
                <div className="flex items-center justify-between pb-2 border-b border-[#291414]">
                  <span className="text-[10px] text-[#888888] uppercase">Plan Actual en Cuenta:</span>
                  <span className="text-white font-bold">{user?.plan?.nombre || user?.planTier || 'Plan Básico (Free)'}</span>
                </div>
                <div className="flex items-center justify-between pb-2 border-b border-[#291414]">
                  <span className="text-[10px] text-[#D4AF37] uppercase font-bold">Nuevo Plan a Pagar:</span>
                  <span className="text-[#D4AF37] font-bold">{activePlan?.nombre} ({activePlan?.precio})</span>
                </div>
                <div className="text-[11px] text-[#e0e0e0] pt-1">
                  Tu plan actual seguirá activo durante el procesamiento. Si el pago se aprueba, la nueva licencia reemplazará el plan actual y actualizará sus beneficios.
                </div>
              </div>
            </div>

            {/* Botones de acción con espera de 5 segundos */}
            <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-3 border-t border-[#222222]">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-sm bg-[#181818] hover:bg-[#252525] text-[#aaaaaa] hover:text-white text-xs font-mono uppercase cursor-pointer transition-colors"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={confirmCountdown > 0}
                onClick={() => {
                  setShowConfirmModal(false);
                  handleProcessPayment();
                }}
                className={`w-full sm:w-auto px-5 py-2.5 rounded-sm text-xs font-mono uppercase tracking-wider font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md ${
                  confirmCountdown > 0
                    ? 'bg-[#222222] text-[#666666] border border-[#333333] cursor-not-allowed opacity-60'
                    : 'bg-red-600 hover:bg-red-500 text-white border border-red-400 shadow-[0_0_15px_rgba(239,68,68,0.4)] active:scale-95'
                }`}
              >
                {confirmCountdown > 0 ? (
                  <>
                    <Clock className="w-3.5 h-3.5 animate-spin text-[#aaaaaa]" />
                    <span>Espere {confirmCountdown}s...</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Sí, estoy seguro, pagar y cambiar plan</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimal Footer */}
      <footer className="relative z-20 border-t border-[#1f1f1f] py-4 px-6 text-center font-mono text-[11px] text-[#555] flex flex-col sm:flex-row items-center justify-between gap-2 max-w-5xl mx-auto w-full">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#888]" />
          <span>ENTORNO SEGURO // INTEGRACIÓN PASARELA BANCARIA COLOMBIA</span>
        </div>
        <span>VOTALITY &copy; 2026</span>
      </footer>
    </div>
  );
};
