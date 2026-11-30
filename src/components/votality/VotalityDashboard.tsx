import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Users,
  BarChart2,
  Radio,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  KeyRound,
  X,
  RefreshCw,
  Smartphone,
  Plus,
} from 'lucide-react';
import {
  AdminPlanTier,
  CensusSectorData,
  FormField,
  Interviewer,
  PLAN_CONFIGS,
  SearchLocationTarget,
  SurveyRecord,
  SurveyTemplate,
  UserRole,
} from '../../types/votality';
import {
  INITIAL_CENSUS_SECTORS,
  INITIAL_FORM_FIELDS,
  INITIAL_INTERVIEWERS,
} from '../../data/votalityMock';
import { VotalityNavbar, VotalityFilterSelection } from './VotalityNavbar';
import { VotalityMap } from './VotalityMap';
import { VotalityCaptureModal } from './VotalityCaptureModal';
import { VotalityFormEditorModal } from './VotalityFormEditorModal';
import { VotalityRespondentsModal } from './VotalityRespondentsModal';
import { VotalityStatisticsModal } from './VotalityStatisticsModal';
import { VotalityUpgradeModal } from './VotalityUpgradeModal';
import { VotalityProjectSetupModal } from './VotalityProjectSetupModal';
import { VotalityInvitationsModal } from './VotalityInvitationsModal';
import { VotalityTutorialModal } from './VotalityTutorialModal';
import { VotalityPinDetailDrawer } from './VotalityPinDetailDrawer';
import { VotalityRelocateModal } from './VotalityRelocateModal';
import { VotalityAddonPaymentModal } from './VotalityAddonPaymentModal';
import { VotalityPremiumPaymentModal } from './VotalityPremiumPaymentModal';
import { ScreenProtectionGuard } from '../security/ScreenProtectionGuard';
import {
  searchTerritorialLocal,
  fetchReverseGeocode,
  reverseGeocodeLocal,
  GeoSearchResult,
  GeoSuggestItem,
} from '../../data/colombiaTerritoryData';

import { UserSession } from '../auth/AuthPage';
import { updateUserPlanInStore } from '../../utils/userStore';

interface VotalityDashboardProps {
  currentUser?: UserSession | null;
  onLogout?: () => void;
  onNavigateToJoin?: (token: string) => void;
  onOpenUpgradeModal?: () => void;
  onUpdateProjectName?: (projectName: string) => void;
  onNavigateToLanding?: () => void;
}

function resolveUserRoleAndTier(
  user?: UserSession | null,
  overridePlan?: string | null
): { role: UserRole; tier: AdminPlanTier } {
  if (!user) {
    return { role: 'admin', tier: 'comunal' };
  }
  const roleUpper = (user.role || '').toUpperCase();
  const planUpper = (overridePlan || user.plan?.codigo || user.planTier || '').toUpperCase();

  if (roleUpper === 'ENCUESTADOR') {
    return { role: 'encuestador', tier: 'comunal' };
  }

  // 1. Plan Premium: Solo para la cuenta individual que lo adquirió
  if (planUpper === 'PREMIUM' || roleUpper === 'PREMIUM') {
    return { role: 'admin', tier: 'premium' };
  }

  // 2. Plan Empresarial e Institucional
  if (planUpper === 'EMPRESARIAL' || planUpper === 'INSTITUCIONAL') {
    return { role: 'admin', tier: 'departamental' };
  }

  // 3. Planes por Campaña Territorial Oficial
  if (planUpper === 'MUNICIPAL') {
    return { role: 'admin', tier: 'municipal' };
  }

  if (planUpper === 'DEPARTAMENTAL' || roleUpper === 'SUPERADMIN') {
    return { role: 'admin', tier: 'departamental' };
  }

  if (planUpper === 'COMUNAL') {
    return { role: 'admin', tier: 'comunal' };
  }

  // 4. Plan Básico (Free): Si la cuenta fue registrada gratis, se mantiene gratis a menos que mejore individualmente
  if (
    roleUpper === 'USUARIO_FREE' ||
    roleUpper === 'FREE' ||
    planUpper === 'FREE' ||
    (!planUpper && roleUpper !== 'ADMIN_CAMPANA' && roleUpper !== 'SUPERADMIN')
  ) {
    return { role: 'free', tier: 'comunal' };
  }

  return { role: 'admin', tier: 'comunal' };
}

export const VotalityDashboard: React.FC<VotalityDashboardProps> = ({ 
  currentUser,
  onLogout, 
  onNavigateToJoin,
  onOpenUpgradeModal,
  onUpdateProjectName,
  onNavigateToLanding,
}) => {
  // Plan Override para activación inmediata de Suscripción Premium en vivo (estrictamente por cuenta individual)
  const [activePlanOverride, setActivePlanOverride] = useState<string | null>(() => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('votality_user_plan');
        localStorage.removeItem('votality_premium_paid');
      }
      if (currentUser?.email) {
        return localStorage.getItem(`votality_user_plan_${currentUser.email.trim().toLowerCase()}`);
      }
      return null;
    } catch {
      return null;
    }
  });

  // Mantener sincronizado el plan con la cuenta autenticada actual y evitar fugas entre cuentas
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('votality_user_plan');
      localStorage.removeItem('votality_premium_paid');
    }
    if (currentUser?.email) {
      const planForUser = localStorage.getItem(`votality_user_plan_${currentUser.email.trim().toLowerCase()}`);
      setActivePlanOverride(planForUser);
    } else {
      setActivePlanOverride(null);
    }
  }, [currentUser?.email]);

  // Role & Plan State derived strictly from authenticated user session + override
  const { role: currentRole, tier: adminTier } = resolveUserRoleAndTier(
    currentUser,
    activePlanOverride
  );

  // Nombre del Proyecto ingresado por el usuario (aplica para los 4 planes)
  const [projectName, setProjectName] = useState<string>(() => {
    return (
      currentUser?.projectName ||
      currentUser?.proyecto_nombre ||
      localStorage.getItem(`votality_project_${currentUser?.email || 'default'}`) ||
      localStorage.getItem(`voxpin_project_${currentUser?.email || 'default'}`) ||
      (currentRole === 'encuestador' ? localStorage.getItem('votality_last_project_name') || localStorage.getItem('voxpin_last_project_name') || '' : '')
    );
  });

  // Si el usuario es un encuestador y aún no tiene nombre de proyecto local, consultamos la sesión de su campaña
  useEffect(() => {
    if (currentRole === 'encuestador' && !projectName) {
      const fetchSession = async () => {
        try {
          const res = await fetch('/api/v1/encuestador/session/');
          if (res.ok) {
            const data = await res.json();
            if (data?.proyecto?.nombre) {
              setProjectName(data.proyecto.nombre);
              if (onUpdateProjectName) {
                onUpdateProjectName(data.proyecto.nombre);
              }
              return;
            }
          }
        } catch {
          // Continuar a fallback
        }
        const fallback =
          localStorage.getItem('votality_last_project_name') ||
          localStorage.getItem('voxpin_last_project_name') ||
          '';
        if (fallback) {
          setProjectName(fallback);
        }
      };
      fetchSession();
    }
  }, [currentRole, projectName, onUpdateProjectName]);

  // Sectors & Active Selection
  const [sectors] = useState<CensusSectorData[]>(INITIAL_CENSUS_SECTORS);
  const [selectedSector, setSelectedSector] = useState<CensusSectorData>(INITIAL_CENSUS_SECTORS[0]);
  const [mapCenter, setMapCenter] = useState<[number, number]>(INITIAL_CENSUS_SECTORS[0].center);

  // Interviewers Data (Quotas)
  const [interviewers, setInterviewers] = useState<Interviewer[]>(INITIAL_INTERVIEWERS);

  // Identificador único de campaña (campana_id) para el Mapa Único Maestro por API
  const tenantId = useMemo(() => {
    return (
      currentUser?.campana_id ||
      (currentUser as any)?.campaignId ||
      (currentUser?.id ? `camp_${currentUser.id}` : 'camp_master_departamental')
    );
  }, [currentUser]);

  // Plantillas de Encuesta gestionadas directamente contra la API en la nube (cero almacenamiento offline)
  const [templates, setTemplates] = useState<SurveyTemplate[]>([]);
  const activeTemplate = useMemo(
    () => templates.find((t) => t.activa) || templates[0] || null,
    [templates]
  );
  const formFields: FormField[] = useMemo(
    () => (activeTemplate?.campos && activeTemplate.campos.length > 0 ? activeTemplate.campos : INITIAL_FORM_FIELDS),
    [activeTemplate]
  );

  // Pines georreferenciados cargados EXCLUSIVAMENTE desde la API en la nube (cero localStorage / offline en Web)
  const [pins, setPins] = useState<SurveyRecord[]>([]);
  const [isSyncingApi, setIsSyncingApi] = useState<boolean>(false);

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [inspectedPin, setInspectedPin] = useState<SurveyRecord | null>(null);

  // Autodetección de ubicación inicial del Administrador en Colombia
  useEffect(() => {
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          setMapCenter([lat, lng]);

          const localRev = reverseGeocodeLocal(lat, lng);
          if (localRev.municipio && localRev.departamento) {
            setSelectedSector((prev) => ({
              ...prev,
              name: localRev.barrio ? `${localRev.barrio} (${localRev.municipio})` : localRev.municipio,
              department: localRev.departamento,
              municipality: localRev.municipio,
              center: [lat, lng],
            }));
          }
        },
        () => {
          // Mantener vista inicial de Colombia si el GPS no está disponible
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
      );
    }
  }, []);

  // Carga directa desde la API en la nube: Pines vinculados únicamente al campana_id del Administrador
  const fetchCloudSurveys = useCallback(async (showFeedback = false) => {
    setIsSyncingApi(true);
    try {
      const res = await fetch(`/api/v1/surveys/?campana_id=${encodeURIComponent(tenantId)}`, {
        cache: 'no-store',
        headers: {
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
        },
      });
      if (!res.ok) {
        throw new Error(`Error API (${res.status})`);
      }
      const data = await res.json();
      const cloudSurveys: SurveyRecord[] = Array.isArray(data?.results)
        ? data.results.filter((s: SurveyRecord) => !s.campaignId || s.campaignId === tenantId)
        : [];
      setPins(cloudSurveys);
      if (showFeedback) {
        showToast(`Mapa sincronizado con la nube (${cloudSurveys.length} pines en campaña).`, 'info');
      }
    } catch (err) {
      console.error('Error cargando encuestas desde la API en la nube:', err);
      if (showFeedback) {
        showToast('No se pudo conectar con la API en la nube. Verifica tu conexión.', 'alert');
      }
    } finally {
      setIsSyncingApi(false);
    }
  }, [tenantId, currentUser?.token]);

  // Carga directa desde la API en la nube: Plantillas de la campaña
  const fetchCloudTemplates = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/plantillas/?campana_id=${encodeURIComponent(tenantId)}`, {
        cache: 'no-store',
        headers: {
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.results)) {
          setTemplates(data.results);
        }
      }
    } catch (err) {
      console.error('Error cargando plantillas desde la API:', err);
    }
  }, [tenantId, currentUser?.token]);

  useEffect(() => {
    fetchCloudSurveys(false);
    fetchCloudTemplates();
  }, [fetchCloudSurveys, fetchCloudTemplates]);

  // Guardar o crear plantilla directamente en la nube
  const handleSaveTemplateToCloud = async (
    template: SurveyTemplate,
    isNew: boolean
  ): Promise<SurveyTemplate> => {
    const actuallyNew = isNew || !template.id;
    const endpoint = actuallyNew
      ? '/api/v1/plantillas/'
      : `/api/v1/plantillas/${encodeURIComponent(template.id)}/`;
    const method = actuallyNew ? 'POST' : 'PUT';

    const res = await fetch(endpoint, {
      method,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Campaign-Id': tenantId,
        ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
      },
      body: JSON.stringify({
        ...template,
        campanaId: tenantId,
        campana_id: tenantId,
        clausula_habeas_data: template.clausula_habeas_data || template.habeasData?.textoLegal,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error || data?.detail || 'No se pudo guardar la plantilla en la base de datos en la nube.');
    }

    const savedTemplate: SurveyTemplate = (data?.data as SurveyTemplate) || template;

    if (Array.isArray(data?.results) && data.results.length > 0) {
      setTemplates(data.results);
    } else {
      setTemplates((prev) => {
        const withoutOld = prev.filter((t) => t.id !== savedTemplate.id);
        if (savedTemplate.activa) {
          return [savedTemplate, ...withoutOld.map((t) => ({ ...t, activa: false }))];
        }
        return [savedTemplate, ...withoutOld];
      });
      await fetchCloudTemplates();
    }
    showToast(
      `Plantilla "${savedTemplate.nombre}" guardada en la nube con censura y cláusula Habeas Data Ley 1581.`,
      'info'
    );
    return savedTemplate;
  };

  const handleDeleteTemplateFromCloud = async (templateId: string) => {
    try {
      const res = await fetch(`/api/v1/plantillas/${encodeURIComponent(templateId)}/`, {
        method: 'DELETE',
        cache: 'no-store',
        headers: {
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || 'No se pudo eliminar la plantilla.', 'alert');
        return;
      }
      if (Array.isArray(data?.results)) {
        setTemplates(data.results);
      }
      showToast('Plantilla eliminada de la base de datos en la nube.', 'info');
    } catch {
      showToast('Error de red al eliminar la plantilla en la nube.', 'alert');
    }
  };

  const handleSelectActiveTemplateInCloud = async (template: SurveyTemplate) => {
    await handleSaveTemplateToCloud({ ...template, activa: true }, false);
  };

  // Geocoding and Search Target State
  const [searchTarget, setSearchTarget] = useState<SearchLocationTarget | null>(null);

  // Conteo de Pines Únicos acumulados por ubicación (~3 metros: 4 decimales)
  // Las encuestas en la misma ubicación se acumulan y NO consumen pines adicionales del plan
  const uniquePinLocationsCount = useMemo(() => {
    const set = new Set<string>();
    pins.forEach((p) => {
      set.add(`${p.lat.toFixed(4)},${p.lng.toFixed(4)}`);
    });
    return set.size;
  }, [pins]);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [topBarFilterText, setTopBarFilterText] = useState<string>('');
  const [detectedAddress, setDetectedAddress] = useState<string>('');

  // Filtro Territorial y de Equipo: Departamentos, Municipios y Encuestadores
  const [activeFilter, setActiveFilter] = useState<VotalityFilterSelection | null>(null);

  const displayedPins = useMemo(() => {
    if (!activeFilter) return pins;
    return pins.filter((p) => {
      if (activeFilter.type === 'departamento') {
        const dep = (p.departamento || (p.answers?.departamento as string) || '').trim().toLowerCase();
        return dep === activeFilter.value.trim().toLowerCase();
      }
      if (activeFilter.type === 'municipio') {
        const mun = (p.municipio || (p.answers?.municipio as string) || '').trim().toLowerCase();
        return mun === activeFilter.value.trim().toLowerCase();
      }
      if (activeFilter.type === 'encuestador') {
        const surveyor = (p.surveyorName || (p.answers?.encuestador as string) || '').trim().toLowerCase();
        return surveyor === activeFilter.value.trim().toLowerCase() || p.surveyorId === activeFilter.value;
      }
      return true;
    });
  }, [pins, activeFilter]);

  const handleApplyFilter = (filter: VotalityFilterSelection | null) => {
    setActiveFilter(filter);
    if (!filter) {
      showToast('Filtro eliminado · Mostrando todos los pines', 'info');
      return;
    }

    const matching = pins.filter((p) => {
      if (filter.type === 'departamento') {
        const dep = (p.departamento || (p.answers?.departamento as string) || '').trim().toLowerCase();
        return dep === filter.value.trim().toLowerCase();
      }
      if (filter.type === 'municipio') {
        const mun = (p.municipio || (p.answers?.municipio as string) || '').trim().toLowerCase();
        return mun === filter.value.trim().toLowerCase();
      }
      if (filter.type === 'encuestador') {
        const surveyor = (p.surveyorName || (p.answers?.encuestador as string) || '').trim().toLowerCase();
        return surveyor === filter.value.trim().toLowerCase() || p.surveyorId === filter.value;
      }
      return true;
    });

    if (matching.length > 0) {
      const avgLat = matching.reduce((sum, p) => sum + p.lat, 0) / matching.length;
      const avgLng = matching.reduce((sum, p) => sum + p.lng, 0) / matching.length;
      setMapCenter([avgLat, avgLng]);
      showToast(`Filtro aplicado: ${filter.label} (${matching.length} pines)`, 'info');
    } else {
      showToast(`Filtro aplicado: ${filter.label} (0 pines encontrados)`, 'info');
    }
  };

  // Modals Visibility
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [isFormEditorOpen, setIsFormEditorOpen] = useState(false);
  const [isRespondentsOpen, setIsRespondentsOpen] = useState(false);
  const [isStatisticsOpen, setIsStatisticsOpen] = useState(false);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState(false);
  const [isPremiumPaymentOpen, setIsPremiumPaymentOpen] = useState(false);
  const [isInvitationsOpen, setIsInvitationsOpen] = useState(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [isFirstTimeTutorial, setIsFirstTimeTutorial] = useState(false);

  // Manejo de actualización de plan: Si el usuario está en Plan Gratis, se le envía a pagar el Plan Premium
  const handleOpenUpgrade = () => {
    if (currentRole === 'free') {
      setIsPremiumPaymentOpen(true);
    } else if (onOpenUpgradeModal) {
      onOpenUpgradeModal();
    } else {
      setIsUpgradeOpen(true);
    }
  };

  // Confirmación de pago y activación en vivo del Plan Premium (estrictamente para esta cuenta individual)
  const handleConfirmPremiumPayment = () => {
    setIsPremiumPaymentOpen(false);
    if (currentUser?.email) {
      const cleanEmail = currentUser.email.trim().toLowerCase();
      setActivePlanOverride('PREMIUM');
      try {
        localStorage.setItem(`votality_user_plan_${cleanEmail}`, 'PREMIUM');
        localStorage.removeItem('votality_user_plan');
        updateUserPlanInStore(cleanEmail, 'PREMIUM');
        const updatedUser = {
          ...currentUser,
          planTier: 'PREMIUM',
          role: 'ADMIN_CAMPANA',
          plan: {
            codigo: 'PREMIUM',
            nombre: 'Plan Premium',
            limite_encuestadores: 30,
            limite_pines: 1000,
          },
        };
        localStorage.setItem('votality_user', JSON.stringify(updatedUser));
      } catch (e) {
        console.error(e);
      }
    }
    showToast(
      '¡Suscripción al Plan Premium activada exitosamente para tu cuenta! Has desbloqueado 30 encuestadores, 1.000 pines y reportes analíticos.',
      'info'
    );
  };

  // Apertura automática del tutorial en el primer ingreso al mapa tras autenticarse
  useEffect(() => {
    const userKey = `votality_tutorial_seen_${currentUser?.email || currentUser?.id || 'guest'}`;
    const globalKey = 'votality_tutorial_seen';
    const seen = localStorage.getItem(userKey) || localStorage.getItem(globalKey);
    if (!seen) {
      setIsFirstTimeTutorial(true);
      setIsTutorialOpen(true);
    }
  }, [currentUser?.email, currentUser?.id]);

  const handleCloseTutorial = () => {
    setIsTutorialOpen(false);
    const userKey = `votality_tutorial_seen_${currentUser?.email || currentUser?.id || 'guest'}`;
    try {
      localStorage.setItem(userKey, 'true');
      localStorage.setItem('votality_tutorial_seen', 'true');
    } catch (e) {
      console.error(e);
    }
  };

  const handleOpenTutorialFromProfile = () => {
    setIsFirstTimeTutorial(false);
    setIsTutorialOpen(true);
  };

  // Real-time Toast Notifications (B&W)
  const [toast, setToast] = useState<{ message: string; type: 'info' | 'alert' } | null>(null);

  const showToast = (message: string, type: 'info' | 'alert' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  const currentPlan = currentRole === 'free' ? PLAN_CONFIGS.free : PLAN_CONFIGS[adminTier];

  // Gestión de Paquetes Adicionales de 1.000 Pines ($350.000 COP cada uno, máx 3 compras)
  const [isAddonPaymentOpen, setIsAddonPaymentOpen] = useState(false);
  const addonStorageKey = `votality_addon_packs_${currentUser?.email || 'default'}`;
  const [purchasedAddonPacks, setPurchasedAddonPacks] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(addonStorageKey);
      return saved ? Math.min(3, Math.max(0, parseInt(saved, 10))) : 0;
    } catch {
      return 0;
    }
  });

  const maxPinsAllowed = currentPlan.maxPins + purchasedAddonPacks * 1000;

  const handleCompleteAddonPurchase = () => {
    if (purchasedAddonPacks >= 3) {
      showToast('Límite de compras adicionales alcanzado (3 de 3 paquetes).', 'alert');
      return;
    }
    const nextCount = purchasedAddonPacks + 1;
    setPurchasedAddonPacks(nextCount);
    try {
      localStorage.setItem(addonStorageKey, nextCount.toString());
    } catch (e) {
      console.error(e);
    }
    setIsAddonPaymentOpen(false);
    showToast(
      `¡Pago de $350.000 COP completado con éxito! Se han aumentado 1.000 pines a tu campaña (Nueva capacidad: ${(currentPlan.maxPins + nextCount * 1000).toLocaleString('es-CO')} pines).`,
      'info'
    );
  };

  // Búsqueda Territorial Local en PostGIS (Endpoint interno /api/v1/geosearch/ sin APIs externas)
  const handleGeocodeSearch = async (query: string) => {
    const q = query.trim();
    if (!q) return;

    setIsGeocoding(true);
    try {
      let data: GeoSearchResult | null = null;

      // 1. Consumir el endpoint interno en Django / PostGIS
      try {
        const response = await fetch(`/api/v1/geosearch/?q=${encodeURIComponent(q)}`, {
          headers: {
            Accept: 'application/json',
          },
        });
        if (response.ok) {
          data = await response.json();
        }
      } catch (err) {
        // En caso de que el backend local no esté levantado, utilizar el fallback PostGIS local
      }

      // 2. Fallback de alta velocidad con base territorial local
      if (!data) {
        data = searchTerritorialLocal(q);
      }

      if (!data) {
        showToast(
          'Dirección no encontrada en Colombia. Por favor verifique los datos.',
          'alert'
        );
        return;
      }

      // Validación estricta territorial: Lat [-4.3, 13.5], Lon [-81.8, -66.8]
      if (
        data.lat < -4.3 ||
        data.lat > 13.5 ||
        data.lon < -81.8 ||
        data.lon > -66.8
      ) {
        showToast(
          'Dirección no encontrada en Colombia. Por favor verifique los datos.',
          'alert'
        );
        return;
      }

      const category: SearchLocationTarget['type'] =
        data.tipo === 'departamento'
          ? 'department'
          : data.tipo === 'municipio'
          ? 'municipality'
          : data.tipo === 'localidad'
          ? 'localidad'
          : data.tipo === 'comuna'
          ? 'comuna'
          : data.tipo === 'barrio'
          ? 'barrio'
          : 'address';

      const zoomLevel =
        data.tipo === 'departamento'
          ? 9
          : data.tipo === 'municipio'
          ? 13
          : data.tipo === 'localidad'
          ? 14
          : data.tipo === 'comuna'
          ? 15
          : data.tipo === 'barrio'
          ? 16
          : 17;

      const target: SearchLocationTarget = {
        lat: data.lat,
        lng: data.lon,
        label: data.display_name,
        bbox: data.bbox,
        zoomLevel,
        type: category,
      };

      setSearchTarget(target);
      setMapCenter([data.lat, data.lon]);

      const labelTipo =
        category === 'department'
          ? 'Departamento'
          : category === 'municipality'
          ? 'Municipio'
          : category === 'localidad'
          ? 'Localidad'
          : category === 'comuna'
          ? 'Comuna'
          : category === 'barrio'
          ? 'Barrio'
          : 'Dirección/Vía';

      showToast(
        `Localizado en mapa: ${target.label} (${labelTipo})`,
        'info'
      );
    } catch (err) {
      showToast(
        'Dirección no encontrada en Colombia. Por favor verifique los datos.',
        'alert'
      );
    } finally {
      setIsGeocoding(false);
    }
  };

  // Handle Selection from Google-style Predictive Dropdown
  const handleSelectSuggestion = (item: GeoSuggestItem) => {
    if (item.lat !== undefined && item.lon !== undefined) {
      const category: SearchLocationTarget['type'] =
        item.tipo === 'departamento'
          ? 'department'
          : item.tipo === 'municipio'
          ? 'municipality'
          : item.tipo === 'localidad'
          ? 'localidad'
          : item.tipo === 'comuna'
          ? 'comuna'
          : item.tipo === 'barrio'
          ? 'barrio'
          : 'address';

      const zoomLevel =
        item.tipo === 'departamento'
          ? 9
          : item.tipo === 'municipio'
          ? 13
          : item.tipo === 'localidad'
          ? 14
          : item.tipo === 'comuna'
          ? 15
          : item.tipo === 'barrio'
          ? 16
          : 17;

      const target: SearchLocationTarget = {
        lat: item.lat,
        lng: item.lon,
        label: item.label,
        bbox: item.bbox,
        zoomLevel,
        type: category,
      };

      setSearchTarget(target);
      setMapCenter([item.lat, item.lon]);

      const labelTipo =
        category === 'department'
          ? 'Departamento'
          : category === 'municipality'
          ? 'Municipio'
          : category === 'localidad'
          ? 'Localidad'
          : category === 'comuna'
          ? 'Comuna'
          : category === 'barrio'
          ? 'Barrio'
          : 'Dirección/Vía';

      showToast(
        `Localizado en mapa: ${item.label} (${labelTipo})`,
        'info'
      );
      return;
    }

    handleGeocodeSearch(item.label);
  };

  // Handle Sector Change via Search or Selection
  const handleSelectSector = (sector: CensusSectorData) => {
    setSelectedSector(sector);
    setMapCenter(sector.center);
    setSearchTarget({
      lat: sector.center[0],
      lng: sector.center[1],
      label: `${sector.name}, ${sector.municipality}`,
      zoomLevel: 15,
      type: 'address',
    });
    showToast(`Mapa centrado en: ${sector.name} (${sector.municipality})`, 'info');
  };

  // Handle Delete Interviewer (Action: Confirmation -> DELETE -> Revoke session/token -> Release quota)
  const handleDeleteInterviewer = (id: string) => {
    const target = interviewers.find((i) => i.id === id);
    if (!target) return;

    // Simulate backend DELETE request with session token revocation
    setInterviewers((prev) => prev.filter((i) => i.id !== id));
    showToast(
      `Encuestador ${target.name} eliminado. Sesión y token ${target.sessionToken} revocados al instante. Cupo liberado.`,
      'alert'
    );
  };

  // Manejador para editar encuesta directamente contra la base de datos en la nube (cero almacenamiento offline)
  const handleUpdateSurvey = async (updatedRecord: SurveyRecord) => {
    try {
      const res = await fetch(`/api/v1/surveys/${encodeURIComponent(updatedRecord.id)}/`, {
        method: 'PUT',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
        },
        body: JSON.stringify(updatedRecord),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setPins((prev) => prev.map((p) => (p.id === updatedRecord.id ? updatedRecord : p)));
      showToast(`Información de "${updatedRecord.name}" actualizada en la base de datos en la nube.`, 'info');
    } catch (e) {
      console.error('Error actualizando encuesta en la nube:', e);
      showToast('Error al actualizar el registro en la nube. Verifica tu conexión.', 'alert');
    }
  };

  // Guardar nueva encuesta directamente en la nube al pulsar "+" y pintar de inmediato en el mapa
  const handleSaveSurveyDirectlyToCloud = async (
    surveyData: Omit<SurveyRecord, 'id' | 'createdAt'>,
    plantillaId?: string
  ) => {
    try {
      const targetPlantillaId = plantillaId || (surveyData as any).plantillaId || activeTemplate?.id || templates[0]?.id;
      const payload = {
        ...surveyData,
        campana_id: tenantId,
        campaignId: tenantId,
        plantilla_id: targetPlantillaId,
        plantillaId: targetPlantillaId,
        cedula: (surveyData as any).cedula || surveyData.answers?.cedula || '',
        habeas_data_aceptado: surveyData.habeasDataAceptado ?? true,
        habeasDataAceptado: surveyData.habeasDataAceptado ?? true,
        createdAt: new Date().toISOString(),
      };

      const res = await fetch('/api/v1/surveys/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Bearer ${currentUser.token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || errJson.error || `Error ${res.status} al guardar en la nube`);
      }

      const resData = await res.json();
      const newPin: SurveyRecord = resData.data || {
        id: resData.id || `pin-${Date.now()}`,
        ...payload,
        createdAt: new Date().toISOString(),
      };

      // Inserción reactiva inmediata en la capa del mapa
      setPins((prev) => [newPin, ...prev.filter((p) => p.id !== newPin.id)]);
      setSelectedPinId(newPin.id);
      setInspectedPin(newPin);
      setMapCenter([newPin.lat, newPin.lng]);
      showToast(`Encuesta de "${newPin.name}" registrada en la nube. Pin visible en mapa.`, 'info');
      setIsCaptureOpen(false);
    } catch (err: any) {
      console.error('Error al guardar encuesta en nube:', err);
      showToast(err.message || 'Error al persistir encuesta en la nube', 'alert');
      throw err;
    }
  };

  // Estados para Movimiento y Corrección Auditada de Pines
  const [movingPinRecord, setMovingPinRecord] = useState<SurveyRecord | null>(null);
  const [movingPinNewCoords, setMovingPinNewCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [movingPinReason, setMovingPinReason] = useState<string>('Corrección de precisión en puerta');
  const [movingPinClusterScope, setMovingPinClusterScope] = useState<'solo_registro' | 'todo_el_predio'>('solo_registro');

  const handleStartMovePin = (pin: SurveyRecord) => {
    setMovingPinRecord(pin);
    setMovingPinNewCoords({ lat: pin.lat, lng: pin.lng });
    setMovingPinReason('Corrección de precisión en puerta');
    showToast(`Modo edición activo: Ajusta las coordenadas del pin de ${pin.name}.`, 'info');
  };

  const handleConfirmRelocation = async ({
    newLat,
    newLng,
    newAddress,
    newBarrio,
    newMunicipio,
    newDepartamento,
    scope,
    reason,
  }: {
    newLat: number;
    newLng: number;
    newAddress: string;
    newBarrio?: string;
    newMunicipio?: string;
    newDepartamento?: string;
    scope: 'solo_registro' | 'todo_el_predio';
    reason: string;
  }) => {
    if (!movingPinRecord) return;

    // Validar bounds de Colombia
    if (newLat < -4.3 || newLat > 13.5 || newLng < -81.8 || newLng > -66.8) {
      showToast('La nueva ubicación se encuentra fuera de Colombia.', 'alert');
      return;
    }

    const auditEntry = {
      fecha: new Date().toISOString(),
      corregidoPor: currentUser?.name || 'Administrador',
      ubicacionAnterior: { lat: movingPinRecord.lat, lng: movingPinRecord.lng },
      ubicacionNueva: { lat: newLat, lng: newLng },
      motivo: reason,
    };

    if (scope === 'todo_el_predio') {
      const origLat = movingPinRecord.lat;
      const origLng = movingPinRecord.lng;

      const affected = pins.filter(
        (p) => Math.abs(p.lat - origLat) < 0.00008 && Math.abs(p.lng - origLng) < 0.00008
      );
      for (const p of affected) {
        await handleUpdateSurvey({
          ...p,
          lat: newLat,
          lng: newLng,
          address: newAddress || p.address,
          barrio: newBarrio || p.barrio,
          municipio: newMunicipio || p.municipio,
          departamento: newDepartamento || p.departamento,
          fuente: 'ajuste_manual',
          auditTrail: [...(p.auditTrail || []), auditEntry],
          answers: {
            ...p.answers,
            direccion: newAddress || p.address,
            barrio: newBarrio || p.barrio || '',
            municipio: newMunicipio || p.municipio || '',
            departamento: newDepartamento || p.departamento || '',
            fuente_ubicacion: 'ajuste_manual',
          },
        });
      }
      showToast(`Todo el predio (${movingPinRecord.name} y encuestados vinculados) ha sido reubicado en la nube.`, 'info');
    } else {
      const updated: SurveyRecord = {
        ...movingPinRecord,
        lat: newLat,
        lng: newLng,
        address: newAddress || movingPinRecord.address,
        barrio: newBarrio || movingPinRecord.barrio,
        municipio: newMunicipio || movingPinRecord.municipio,
        departamento: newDepartamento || movingPinRecord.departamento,
        fuente: 'ajuste_manual',
        auditTrail: [...(movingPinRecord.auditTrail || []), auditEntry],
        answers: {
          ...movingPinRecord.answers,
          direccion: newAddress || movingPinRecord.address,
          barrio: newBarrio || movingPinRecord.barrio || '',
          municipio: newMunicipio || movingPinRecord.municipio || '',
          departamento: newDepartamento || movingPinRecord.departamento || '',
          fuente_ubicacion: 'ajuste_manual',
        },
      };
      await handleUpdateSurvey(updated);
      showToast(`Pin de ${movingPinRecord.name} reubicado exitosamente en la nube.`, 'info');
    }

    setMapCenter([newLat, newLng]);
    setMovingPinRecord(null);
    setMovingPinNewCoords(null);
  };

  const handleDeleteSurvey = async (surveyId: string) => {
    const target = pins.find((p) => p.id === surveyId);
    const targetName = target ? target.name : 'la encuesta';

    try {
      const res = await fetch(`/api/v1/surveys/${encodeURIComponent(surveyId)}/`, {
        method: 'DELETE',
        cache: 'no-store',
        headers: {
          'X-Campaign-Id': tenantId,
          ...(currentUser?.token ? { Authorization: `Token ${currentUser.token}` } : {}),
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setPins((prev) => prev.filter((p) => p.id !== surveyId));
      if (selectedPinId === surveyId) {
        setSelectedPinId(null);
      }
      showToast(`"${targetName}" eliminada permanentemente de la base de datos en la nube.`, 'alert');
    } catch (e) {
      console.error('Error eliminando encuesta en BD:', e);
      showToast('Error al eliminar el registro en la nube. Verifica tu conexión.', 'alert');
    }
  };

  // Geocodificación Inversa Bidireccional (GPS / Pin Drag -> Barra de Filtro y Formulario)
  const handleReverseGeocodeCoordinates = async (
    lat: number,
    lng: number,
    isDirectGps: boolean = false,
    accuracy?: number
  ) => {
    try {
      const rev = await fetchReverseGeocode(lat, lng);
      if (rev) {
        // 1. Barra de filtro superior: Mostrar texto contextual detectado
        setTopBarFilterText(rev.contexto);

        // 2. Formulario de captura: Rellenar campo Dirección
        setDetectedAddress(rev.direccion);

        // Actualizar directamente el input DOM si está montado
        const inputDir = document.getElementById('input-direccion') as HTMLInputElement | null;
        if (inputDir) {
          inputDir.value = rev.direccion;
          inputDir.dispatchEvent(new Event('input', { bubbles: true }));
          inputDir.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // 3. Sincronizar searchTarget SOLO si NO es GPS directo (el GPS ya tiene su propio marcador de Corona)
        if (!isDirectGps) {
          setSearchTarget({
            lat,
            lng,
            label: rev.direccion,
            zoomLevel: 18,
            type: 'address',
          });
          setMapCenter([lat, lng]);
        }

        const accText = accuracy ? ` (±${Math.round(accuracy)}m)` : '';
        showToast(
          `${isDirectGps ? `GPS satelital${accText}` : 'Pin calibrado'}: ${rev.direccion} [${rev.contexto}]`,
          'info'
        );
      }
    } catch (err) {
      console.warn('Error en geocodificación inversa:', err);
    }
  };

  // Handle Location adjustment from draggable pin
  const handleSearchLocationAdjusted = (newLat: number, newLng: number) => {
    handleReverseGeocodeCoordinates(newLat, newLng, false);
  };

  return (
    <ScreenProtectionGuard enabled adminEmail={currentUser?.email}>
    <div className="relative w-screen h-screen flex flex-col bg-[#000000] text-[#FFFFFF] overflow-hidden select-none font-sans">
      {/* 1. TOP NAVBAR CON TEXTO CONTEXTUAL SINCRONIZADO */}
      <VotalityNavbar
        currentRole={currentRole}
        adminTier={adminTier}
        interviewers={interviewers}
        sectors={sectors}
        selectedSector={selectedSector}
        onSelectSector={handleSelectSector}
        onOpenFormEditor={() => setIsFormEditorOpen(true)}
        onDeleteInterviewer={handleDeleteInterviewer}
        onOpenUpgradeModal={handleOpenUpgrade}
        onGeocodeSearch={handleGeocodeSearch}
        onSelectSuggestion={handleSelectSuggestion}
        isGeocoding={isGeocoding}
        onLogout={onLogout || (() => showToast('Sesión finalizada', 'info'))}
        externalSearchQuery={topBarFilterText}
        onNavigateToJoin={onNavigateToJoin}
        onNavigateToLanding={onNavigateToLanding || (() => (window.location.href = '/'))}
        projectName={projectName}
        currentUser={currentUser}
        onOpenTutorial={handleOpenTutorialFromProfile}
        pins={pins}
        activeFilter={activeFilter}
        onApplyFilter={handleApplyFilter}
        userName={
          currentUser?.name ||
          (currentRole === 'encuestador'
            ? 'Encuestador de Campo'
            : currentRole === 'free'
            ? 'Usuario Plan Free'
            : 'Director de Campaña')
        }
        userEmail={
          currentUser?.email ||
          (currentRole === 'encuestador'
            ? 'encuestador@votality.com'
            : currentRole === 'free'
            ? 'usuario.free@votality.com'
            : 'campana@votality.com')
        }
      />

      {/* 2. CENTER: LEAFLET MAP IN STRICT MONOCHROME */}
      <main className="relative flex-1 w-full h-full overflow-hidden">
        {/* Floating Active Filter Banner sobre el mapa */}
        {activeFilter && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-1.5 bg-[#0a0a0a]/95 border-2 border-[#00FF85] shadow-[0_4px_24px_rgba(0,255,133,0.35)] rounded-sm font-mono text-xs text-white animate-in fade-in slide-in-from-top-2 duration-150 backdrop-blur-md">
            <span className="w-2 h-2 rounded-full bg-[#00FF85] animate-ping" />
            <span className="font-bold text-[#00FF85] uppercase tracking-wider text-[11px]">
              {activeFilter.type}:
            </span>
            <span className="font-semibold text-white truncate max-w-xs">{activeFilter.value}</span>
            <span className="text-[#888888] text-[10px]">
              ({displayedPins.length} {displayedPins.length === 1 ? 'pin filtrado' : 'pines filtrados'})
            </span>
            <button
              onClick={() => handleApplyFilter(null)}
              className="ml-2 px-2 py-0.5 bg-[#171717] hover:bg-white hover:text-black border border-[#444444] hover:border-white text-[10px] font-mono font-bold uppercase tracking-wider rounded-xs transition-all cursor-pointer flex items-center gap-1 active:scale-95"
              title="Restablecer todos los pines"
            >
              <X className="w-3 h-3" />
              <span>Quitar Filtro</span>
            </button>
          </div>
        )}

        <VotalityMap
          pins={displayedPins}
          center={mapCenter}
          zoom={15}
          maxPins={maxPinsAllowed}
          selectedPinId={selectedPinId}
          searchTarget={searchTarget}
          formFields={formFields}
          onPinSelect={(pin) => {
            setSearchTarget(null);
            setSelectedPinId(pin.id);
            setInspectedPin(pin);
            setMapCenter([pin.lat, pin.lng]);
            showToast(`Cámara dirigida al PIN de: ${pin.name} (#${pin.id})`, 'info');
          }}
          onSearchLocationAdjusted={handleSearchLocationAdjusted}
          onGpsLocated={(lat, lng, accuracy) => {
            handleReverseGeocodeCoordinates(lat, lng, true, accuracy);
          }}
          onGpsError={(errorMsg) => {
            showToast(errorMsg, 'alert');
          }}
          onMovePinRequest={handleStartMovePin}
        />

        {/* Drawer / Tarjeta de Información Detallada del Pin Seleccionado */}
        {inspectedPin && (
          <VotalityPinDetailDrawer
            pin={inspectedPin}
            allPinsAtLocation={pins.filter(
              (p) =>
                p.id === inspectedPin.id ||
                (Math.abs(p.lat - inspectedPin.lat) < 0.00008 &&
                  Math.abs(p.lng - inspectedPin.lng) < 0.00008) ||
                (Boolean(p.address && inspectedPin.address) &&
                  p.address.trim().toLowerCase() === inspectedPin.address.trim().toLowerCase() &&
                  (p.municipio || '').toLowerCase() === (inspectedPin.municipio || '').toLowerCase())
            )}
            formFields={formFields}
            onClose={() => setInspectedPin(null)}
            onCenterPin={(pin) => {
              setMapCenter([pin.lat, pin.lng]);
              setSelectedPinId(pin.id);
            }}
            onMovePin={(pin) => {
              setInspectedPin(null);
              handleStartMovePin(pin);
            }}
            onEditPin={(pin) => {
              setInspectedPin(null);
              setSelectedPinId(pin.id);
              setIsRespondentsOpen(true);
            }}
            canEditOrMove={
              currentRole === 'admin' ||
              inspectedPin.surveyorId === (currentUser?.id || 'admin-001')
            }
          />
        )}

        {/* Modal de Reubicación y Corrección de Pin con Minimapa Interactivo y Cambio de Dirección */}
        {movingPinRecord && (
          <VotalityRelocateModal
            pin={movingPinRecord}
            onClose={() => {
              setMovingPinRecord(null);
              setMovingPinNewCoords(null);
            }}
            onConfirmRelocation={handleConfirmRelocation}
          />
        )}

        {/* Indicador de Mapa Único por API en la Nube y Botón Comprar 1.000 Pines Más */}
        <div className="absolute top-4 left-4 z-20 flex flex-col items-start gap-2">
          {/* Badge de Sincronización Directa en la Nube */}
          <div className="bg-[#000000]/90 backdrop-blur-sm border border-[#333333] px-3 py-1.5 rounded-sm flex items-center gap-2 text-[10px] font-mono text-[#aaaaaa] shadow-lg select-none">
            <Radio className="w-3.5 h-3.5 text-[#00FF85] animate-pulse" />
            <span className="text-[#FFFFFF] font-bold tracking-wider">API NUBE • MAPA ÚNICO</span>
            <span className="text-[#444444]">|</span>
            <span className="text-[#FFFFFF] font-bold">
              {uniquePinLocationsCount} / {maxPinsAllowed.toLocaleString('es-CO')} PINES
            </span>
            {purchasedAddonPacks > 0 && (
              <span className="text-[9px] text-amber-300 bg-amber-950/70 border border-[#D4AF37]/50 px-1.5 py-0.2 rounded-xs font-bold">
                (+{(purchasedAddonPacks * 1000).toLocaleString('es-CO')} PINES EXTRA)
              </span>
            )}
            {pins.length > uniquePinLocationsCount && (
              <span className="text-[9px] text-[#888888] bg-[#1a1a1a] px-1 py-0.2 rounded-xs">
                ({pins.length} encuestas acumuladas)
              </span>
            )}
            <button
              type="button"
              onClick={() => fetchCloudSurveys(true)}
              disabled={isSyncingApi}
              className="ml-1 px-1.5 py-0.5 bg-[#141414] hover:bg-white text-[#cccccc] hover:text-black border border-[#333333] rounded-xs flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
              title="Recargar pines directamente desde la API en la nube"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncingApi ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>

          {/* Botón: Comprar 1.000 Pines más con marco dorado (Solo hasta 3 compras, sin precio en el botón) */}
          {currentRole !== 'encuestador' && (
            purchasedAddonPacks < 3 ? (
              <button
                id="btn-comprar-pines-addon"
                onClick={() => setIsAddonPaymentOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 bg-[#000000]/95 hover:bg-[#1a1505] text-[#F59E0B] hover:text-[#FBBF24] border-2 border-[#D4AF37] hover:border-[#FBBF24] rounded-sm font-mono text-[11px] font-bold uppercase tracking-wider shadow-[0_4px_18px_rgba(212,175,55,0.25)] hover:shadow-[0_4px_24px_rgba(212,175,55,0.45)] transition-all cursor-pointer active:scale-95 group"
                title={`Comprar 1.000 pines adicionales (${purchasedAddonPacks}/3 compras realizadas)`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37] group-hover:scale-110 transition-transform" />
                <span>Comprar 1.000 Pines más</span>
                <span className="text-[9px] px-1.5 py-0.2 bg-[#261c04] border border-[#D4AF37]/40 text-amber-300 rounded-xs font-bold">
                  {purchasedAddonPacks}/3
                </span>
              </button>
            ) : (
              <div
                className="flex items-center gap-2 px-3 py-1.5 bg-[#0a0a0a]/90 text-[#887744] border-2 border-[#665522] rounded-sm font-mono text-[10px] uppercase tracking-wider opacity-85 select-none"
                title="Has alcanzado el tope máximo de 3 compras adicionales (+3.000 pines en total)"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Límite de ampliación alcanzado (+3.000 Pines)</span>
              </div>
            )
          )}
        </div>

        {/* 3. BOTTOM-LEFT AREA: ACTION BUTTONS ACCORDING TO ROLE */}
        <div id="contenedor-inferior-izq" className="absolute bottom-6 left-6 z-20 flex items-center gap-3">
          {/* Button: "Encuestados" (Visible ONLY for Admin Campaña; COMPLETAMENTE OCULTO for Free and Encuestador) */}
          {currentRole === 'admin' && (
            <>
              <button
                id="btn-encuestados"
                onClick={() => setIsRespondentsOpen(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-[#000000] hover:bg-[#FFFFFF] text-[#FFFFFF] hover:text-[#000000] border border-[#FFFFFF] rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all shadow-xl cursor-pointer active:scale-95"
                title="Ver padrón alfabético de encuestados A-Z"
              >
                <Users className="w-4 h-4" />
                <span>Encuestados</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-[#222222] text-[#FFFFFF] group-hover:bg-[#000000] group-hover:text-[#FFFFFF] rounded-xs font-mono ml-1">
                  {pins.length}
                </span>
              </button>

              <button
                id="btn-invitar"
                onClick={() => setIsInvitationsOpen(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-[#000000] hover:bg-[#FFFFFF] text-[#FFFFFF] hover:text-[#000000] border border-[#FFFFFF] rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all shadow-xl cursor-pointer active:scale-95"
                title={`Generar enlace de invitación único de un solo uso (Cupos: ${interviewers.filter((i) => i.isActive).length}/${currentPlan.maxInterviewers})`}
              >
                <KeyRound className="w-4 h-4" />
                <span>Invitar</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-[#222222] text-[#FFFFFF] group-hover:bg-[#000000] group-hover:text-[#FFFFFF] rounded-xs font-mono ml-1">
                  {interviewers.filter((i) => i.isActive).length}/{currentPlan.maxInterviewers}
                </span>
              </button>
            </>
          )}

          {/* Button: "Encuestados" for Free, "Estadística" for Admin; COMPLETAMENTE OCULTO for Encuestador */}
          {currentRole !== 'encuestador' && (
            <button
              id={currentRole === 'free' ? 'btn-encuestados' : 'btn-estadistica'}
              onClick={() => setIsStatisticsOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#000000] hover:bg-[#FFFFFF] text-[#FFFFFF] hover:text-[#000000] border border-[#FFFFFF] rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all shadow-xl cursor-pointer active:scale-95"
              title={
                currentRole === 'free'
                  ? 'Ver personas encuestadas (Hasta 100 en Plan Básico)'
                  : 'Abrir panel de tasa de cobertura censal y analítica'
              }
            >
              {currentRole === 'free' ? <Users className="w-4 h-4" /> : <BarChart2 className="w-4 h-4" />}
              <span>{currentRole === 'free' ? 'Encuestados' : 'Estadística'}</span>
              {currentRole === 'free' && (
                <span className="text-[10px] px-1.5 py-0.2 bg-[#222222] text-[#FFFFFF] rounded-xs font-mono ml-0.5">
                  {Math.min(pins.length, 100)}/100
                </span>
              )}
            </button>
          )}
        </div>

        {/* 4. ESQUINA INFERIOR DERECHA: BOTÓN "+ NUEVA ENCUESTA" (Junto a controles de zoom) */}
        <div id="contenedor-inferior-der" className="absolute bottom-4 right-14 sm:right-16 z-20 flex items-center">
          <button
            id="btn-nueva-encuesta"
            onClick={() => setIsCaptureOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2 bg-[#FFFFFF] hover:bg-[#e5e5e5] text-[#000000] border border-[#d4d4d4] rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all shadow-[0_4px_20px_rgba(0,0,0,0.6)] cursor-pointer active:scale-95 group select-none"
            title="Registrar nueva encuesta en la nube seleccionando plantilla territorial"
          >
            <Plus className="w-4 h-4 text-[#000000] group-hover:rotate-90 transition-transform stroke-[2.5]" />
            <span>NUEVA ENCUESTA</span>
          </button>
        </div>

        {/* Contenedor publicitario flotante (#ad-banner) exclusivo para Plan Básico (Free) */}
        {currentRole === 'free' && (
          <div
            id="ad-banner"
            className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center justify-between gap-3 sm:gap-6 bg-[#000000] text-[#FFFFFF] border border-[#2e2e2e] px-4 py-2.5 rounded-sm shadow-[0_8px_30px_rgba(0,0,0,0.85)] font-sans text-xs max-w-[92vw] sm:max-w-xl backdrop-blur-md transition-all select-none"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider bg-[#141414] border border-[#2e2e2e] text-[#888888] px-1.5 py-0.5 rounded-xs">
                Publicidad
              </span>
              <div className="truncate">
                <span className="font-bold text-[#FFFFFF] mr-1.5">Consultoría Territorial 2026:</span>
                <span className="text-[#888888] hidden sm:inline text-[11px]">
                  Microsegmentación espacial y padrón biométrico.
                </span>
              </div>
            </div>

            <button
              onClick={handleOpenUpgrade}
              className="shrink-0 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#000000] bg-[#FFFFFF] hover:bg-[#e5e5e5] px-2.5 py-1 rounded-sm font-bold transition-colors cursor-pointer shadow-sm active:scale-95"
            >
              <Sparkles className="w-3 h-3" />
              <span>Mejorar Plan</span>
            </button>
          </div>
        )}

        {/* Toast Notification (Monochromatic B&W Alert) */}
        {toast && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-top-3 duration-200">
            <div className="bg-[#000000] border-2 border-[#FFFFFF] text-[#FFFFFF] px-4 py-2.5 rounded-sm shadow-2xl flex items-center gap-2.5 text-xs font-mono max-w-md">
              {toast.type === 'alert' ? (
                <ShieldAlert className="w-4 h-4 text-[#FFFFFF] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#FFFFFF] shrink-0" />
              )}
              <span className="leading-snug">{toast.message}</span>
            </div>
          </div>
        )}
      </main>

      {/* 5. MODALS & POP-UPS */}
      {isCaptureOpen && (
        <VotalityCaptureModal
          fields={formFields}
          templates={templates}
          activeTemplateId={activeTemplate?.id}
          surveyorName={currentUser?.name || 'Administrador'}
          surveyorId={currentUser?.id || 'admin-cloud'}
          initialLat={mapCenter[0]}
          initialLng={mapCenter[1]}
          onSaveSurvey={handleSaveSurveyDirectlyToCloud}
          onClose={() => setIsCaptureOpen(false)}
        />
      )}

      {isFormEditorOpen && (
        <VotalityFormEditorModal
          templates={templates}
          activeTemplate={activeTemplate}
          campanaId={tenantId}
          onSaveTemplate={handleSaveTemplateToCloud}
          onDeleteTemplate={handleDeleteTemplateFromCloud}
          onSelectActiveTemplate={handleSelectActiveTemplateInCloud}
          onClose={() => setIsFormEditorOpen(false)}
          userRole={currentRole}
        />
      )}

      {isRespondentsOpen && (
        <VotalityRespondentsModal
          records={pins}
          formFields={formFields}
          templates={templates}
          adminEmail={currentUser?.email || 'admin@votality.com'}
          onClose={() => setIsRespondentsOpen(false)}
          onLocateOnMap={(record) => {
            setSearchTarget(null);
            setSelectedPinId(record.id);
            setInspectedPin(record);
            setMapCenter([record.lat, record.lng]);
            showToast(`Cámara dirigida al PIN de: ${record.name}`, 'info');
          }}
          onUpdateRecord={handleUpdateSurvey}
          onDeleteRecord={handleDeleteSurvey}
        />
      )}

      {isStatisticsOpen && (
        <VotalityStatisticsModal
          records={pins}
          interviewers={interviewers}
          onClose={() => setIsStatisticsOpen(false)}
          onLocateOnMap={(record) => {
            setSearchTarget(null);
            setSelectedPinId(record.id);
            setInspectedPin(record);
            setMapCenter([record.lat, record.lng]);
            showToast(`Cámara dirigida al PIN de: ${record.name}`, 'info');
          }}
          isFreePlan={currentRole === 'free'}
          adminTier={adminTier}
          projectName={projectName}
          userRole={currentRole}
          currentUser={currentUser}
          formFields={formFields}
          onUpgrade={() => {
            setIsStatisticsOpen(false);
            handleOpenUpgrade();
          }}
        />
      )}

      {isUpgradeOpen && (
        <VotalityUpgradeModal
          currentUser={currentUser}
          onClose={() => setIsUpgradeOpen(false)}
        />
      )}

      {/* Modal Universal Simplificado: Enlace en Espera y Lista Activa */}
      <VotalityInvitationsModal
        isOpen={isInvitationsOpen}
        onClose={() => setIsInvitationsOpen(false)}
        adminTier={adminTier}
        activeInterviewersCount={interviewers.filter((i) => i.isActive).length}
        maxInterviewers={currentPlan.maxInterviewers}
        onNavigateToJoin={onNavigateToJoin}
        onSyncInterviewers={(activos) => {
          if (activos && activos.length > 0) {
            setInterviewers(
              activos.map((a) => ({
                id: a.id,
                name: a.nombre_completo,
                email: a.email || `${a.nombre_completo.toLowerCase().replace(/\s+/g, '.')}@votality.com`,
                phone: a.telefono || '+57 300 000 0000',
                registeredAt: new Date().toISOString(),
                sessionToken: `tok_${a.id}`,
                totalSurveys: a.totalSurveys || 0,
                isActive: true,
              }))
            );
          }
        }}
      />

      {/* Pantalla Intermedia Obligatoria: Definir Proyecto de Investigación (Solo admin/creadores, los encuestadores heredan el proyecto) */}
      <VotalityProjectSetupModal
        isOpen={!projectName && currentRole !== 'encuestador'}
        userEmail={currentUser?.email}
        userId={currentUser?.id}
        onProjectSaved={(name) => {
          setProjectName(name);
          try {
            localStorage.setItem(`votality_project_${currentUser?.email || 'default'}`, name);
            localStorage.setItem('votality_last_project_name', name);
          } catch (e) {
            console.error(e);
          }
          if (onUpdateProjectName) {
            onUpdateProjectName(name);
          }
        }}
      />

      {/* Modal / Card Carrusel de Tutoriales en Video Oficiales */}
      <VotalityTutorialModal
        isOpen={isTutorialOpen}
        onClose={handleCloseTutorial}
        isFirstTime={isFirstTimeTutorial}
      />

      {/* Modal de Pago para Paquete Adicional de 1.000 Pines ($350.000 COP, máx 3 compras) */}
      <VotalityAddonPaymentModal
        isOpen={isAddonPaymentOpen}
        onClose={() => setIsAddonPaymentOpen(false)}
        onConfirmPayment={handleCompleteAddonPurchase}
        currentMaxPins={maxPinsAllowed}
        purchasedCount={purchasedAddonPacks}
        userEmail={currentUser?.email}
        userName={currentUser?.name}
      />

      {/* Modal de Pago Directo para Plan Premium ($120.000 COP / mes) */}
      <VotalityPremiumPaymentModal
        isOpen={isPremiumPaymentOpen}
        onClose={() => setIsPremiumPaymentOpen(false)}
        onConfirmPayment={handleConfirmPremiumPayment}
        userEmail={currentUser?.email}
        userName={currentUser?.name}
      />
    </div>
    </ScreenProtectionGuard>
  );
};

