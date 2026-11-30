import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Edit3,
  Search,
  User,
  LogOut,
  Copy,
  Check,
  Trash2,
  Sparkles,
  Shield,
  Layers,
  ChevronDown,
  X,
  MapPin,
  Users,
  ExternalLink,
  Loader2,
  KeyRound,
  PlayCircle,
  Compass,
  Building,
  ArrowRight,
  Filter,
} from 'lucide-react';
import { AdminPlanTier, CensusSectorData, Interviewer, PLAN_CONFIGS, UserRole, SurveyRecord } from '../../types/votality';
import { GeoSuggestItem, getTerritorialSuggestions } from '../../data/colombiaTerritoryData';
import { VotalityInvitationsModal } from './VotalityInvitationsModal';
import { ModuloEntrevistadores } from './ModuloEntrevistadores';
import { UserSession } from '../auth/AuthPage';
import { CAMPAIGN_DATA_POLICY, CAMPAIGN_PLAN_TIERS, PREMIUM_DATA_POLICY, PREMIUM_PRICE } from '../../data/planCatalog';

export interface VotalityFilterSelection {
  type: 'departamento' | 'municipio' | 'encuestador';
  value: string;
  label: string;
}

interface VotalityNavbarProps {
  currentRole: UserRole;
  adminTier: AdminPlanTier;
  interviewers: Interviewer[];
  sectors: CensusSectorData[];
  selectedSector: CensusSectorData;
  onSelectSector: (sector: CensusSectorData) => void;
  onOpenFormEditor: () => void;
  onDeleteInterviewer: (id: string) => void;
  onRoleChange?: (role: UserRole) => void;
  onTierChange?: (tier: AdminPlanTier) => void;
  onOpenUpgradeModal: () => void;
  onLogout: () => void;
  onGeocodeSearch: (query: string) => void;
  onSelectSuggestion?: (item: GeoSuggestItem) => void;
  isGeocoding?: boolean;
  userName?: string;
  userEmail?: string;
  projectName?: string;
  externalSearchQuery?: string;
  onNavigateToJoin?: (token: string) => void;
  sessionToken?: string;
  onNavigateToLanding?: () => void;
  currentUser?: UserSession | null;
  onOpenTutorial?: () => void;
  pins?: SurveyRecord[];
  activeFilter?: VotalityFilterSelection | null;
  onApplyFilter?: (filter: VotalityFilterSelection | null) => void;
}

export const VotalityNavbar: React.FC<VotalityNavbarProps> = ({
  currentRole,
  adminTier,
  interviewers,
  sectors,
  selectedSector,
  onSelectSector,
  onOpenFormEditor,
  onDeleteInterviewer,
  onRoleChange,
  onTierChange,
  onOpenUpgradeModal,
  onLogout,
  onGeocodeSearch,
  onSelectSuggestion,
  isGeocoding = false,
  userName = 'Administrador General',
  userEmail = 'direccion@votality.gov.co',
  projectName,
  externalSearchQuery,
  onNavigateToJoin,
  sessionToken,
  onNavigateToLanding,
  currentUser,
  onOpenTutorial,
  pins = [],
  activeFilter = null,
  onApplyFilter,
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isInvitationsModalOpen, setIsInvitationsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(externalSearchQuery || '');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [filterTab, setFilterTab] = useState<'todos' | 'departamentos' | 'municipios' | 'encuestadores'>('todos');
  const [suggestions, setSuggestions] = useState<GeoSuggestItem[]>([]);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState<number>(-1);

  // Sincronización con el filtro activo seleccionado
  useEffect(() => {
    if (activeFilter) {
      setSearchQuery(activeFilter.label);
    } else if (externalSearchQuery !== undefined) {
      setSearchQuery(externalSearchQuery);
    }
  }, [activeFilter, externalSearchQuery]);

  const profileRef = useRef<HTMLDivElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const currentPlan = currentRole === 'free' ? PLAN_CONFIGS.free : PLAN_CONFIGS[adminTier];
  const activeInterviewersCount = interviewers.filter((i) => i.isActive).length;
  const isQuotaFull = currentRole === 'admin' && activeInterviewersCount >= currentPlan.maxInterviewers;

  // Determinar rol efectivo
  const isEncuestador =
    currentRole === 'encuestador' ||
    currentUser?.role?.toUpperCase() === 'ENCUESTADOR';

  const isFree = currentRole === 'free' && !isEncuestador;
  const isAdmin = !isEncuestador && !isFree;

  const campaignPlan = isAdmin ? CAMPAIGN_PLAN_TIERS.find((plan) => plan.codigo.toLowerCase() === adminTier) : undefined;
  const isPremium = isAdmin && adminTier === 'premium';
  const planTitle = isEncuestador ? 'Acceso de encuestador'
    : isFree ? 'Plan Básico'
    : isPremium ? 'Plan Premium'
    : campaignPlan?.nombre ?? currentPlan.name;
  const planPrice = isEncuestador ? 'Por invitación'
    : isFree ? 'Gratis'
    : isPremium ? `${PREMIUM_PRICE} al mes`
    : `${campaignPlan?.precio ?? ''} por 6 meses`;
  const dataPolicy = isPremium ? PREMIUM_DATA_POLICY : campaignPlan ? CAMPAIGN_DATA_POLICY : undefined;

  // Close profile on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Google-style predictive territorial autocompletion with 280ms debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setActiveSuggestionIndex(-1);
      return;
    }

    const timer = setTimeout(async () => {
      let fetched: GeoSuggestItem[] = [];
      try {
        const res = await fetch(`/api/v1/geosearch/suggest/?q=${encodeURIComponent(q)}`, {
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          fetched = await res.json();
        }
      } catch {
        // Fallback local inmediato a PostGIS
      }

      if (!fetched || fetched.length === 0) {
        fetched = getTerritorialSuggestions(q, 5);
      }

      setSuggestions(fetched.slice(0, 5));
      setActiveSuggestionIndex(-1);
    }, 280);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // 1. Departamentos que fueron encuestados
  const surveyedDepartamentos = useMemo(() => {
    if (!pins || pins.length === 0) return [];
    const map = new Map<string, { name: string; count: number; municipios: Set<string> }>();

    pins.forEach((p) => {
      const dep = (p.departamento || (p.answers?.departamento as string) || '').trim();
      if (!dep) return;
      const mun = (p.municipio || (p.answers?.municipio as string) || '').trim();
      const existing = map.get(dep) || { name: dep, count: 0, municipios: new Set<string>() };
      existing.count += 1;
      if (mun) existing.municipios.add(mun);
      map.set(dep, existing);
    });

    return Array.from(map.values())
      .map((d) => ({
        name: d.name,
        count: d.count,
        municipiosCount: d.municipios.size,
      }))
      .sort((a, b) => b.count - a.count);
  }, [pins]);

  // 2. Municipios que fueron encuestados
  const surveyedMunicipios = useMemo(() => {
    if (!pins || pins.length === 0) return [];
    const map = new Map<string, { name: string; departamento: string; count: number; barrios: Set<string> }>();

    pins.forEach((p) => {
      const mun = (p.municipio || (p.answers?.municipio as string) || '').trim();
      if (!mun) return;
      const dep = (p.departamento || (p.answers?.departamento as string) || '').trim();
      const barrio = (p.barrio || (p.answers?.barrio as string) || '').trim();
      const key = `${mun.toLowerCase()}__${dep.toLowerCase()}`;
      const existing = map.get(key) || { name: mun, departamento: dep, count: 0, barrios: new Set<string>() };
      existing.count += 1;
      if (barrio) existing.barrios.add(barrio);
      map.set(key, existing);
    });

    return Array.from(map.values())
      .map((m) => ({
        name: m.name,
        departamento: m.departamento,
        count: m.count,
        barriosCount: m.barrios.size,
      }))
      .sort((a, b) => b.count - a.count);
  }, [pins]);

  // 3. Encuestadores (Aparecerá un Card de los nombres de los encuestadores, y mostrarán los pines e información con buen front-end UI)
  const surveyedEncuestadores = useMemo(() => {
    const map = new Map<string, {
      name: string;
      id: string;
      count: number;
      respondentsCount: number;
      municipios: Set<string>;
      departamentos: Set<string>;
      lastSurveyAt: string | null;
    }>();

    (pins || []).forEach((p) => {
      const rawName = (p.surveyorName || (p.answers?.encuestador as string) || 'Encuestador de Campo').trim();
      const survId = p.surveyorId || rawName;
      const mun = (p.municipio || (p.answers?.municipio as string) || '').trim();
      const dep = (p.departamento || (p.answers?.departamento as string) || '').trim();
      const respCount = p.respondents && p.respondents.length > 0 ? p.respondents.length : 1;

      const existing = map.get(rawName) || {
        name: rawName,
        id: survId,
        count: 0,
        respondentsCount: 0,
        municipios: new Set<string>(),
        departamentos: new Set<string>(),
        lastSurveyAt: null,
      };

      existing.count += 1;
      existing.respondentsCount += respCount;
      if (mun) existing.municipios.add(mun);
      if (dep) existing.departamentos.add(dep);
      if (p.createdAt) {
        if (!existing.lastSurveyAt || new Date(p.createdAt) > new Date(existing.lastSurveyAt)) {
          existing.lastSurveyAt = p.createdAt;
        }
      }
      map.set(rawName, existing);
    });

    // También incluir miembros de interviewers si existen
    (interviewers || []).forEach((inv) => {
      if (!map.has(inv.name)) {
        map.set(inv.name, {
          name: inv.name,
          id: inv.id,
          count: inv.totalSurveys || 0,
          respondentsCount: inv.totalSurveys || 0,
          municipios: new Set<string>(),
          departamentos: new Set<string>(),
          lastSurveyAt: inv.registeredAt || null,
        });
      }
    });

    return Array.from(map.values())
      .map((e) => ({
        id: e.id,
        name: e.name,
        count: e.count,
        respondentsCount: e.respondentsCount,
        municipiosList: Array.from(e.municipios),
        departamentosList: Array.from(e.departamentos),
        lastSurveyAt: e.lastSurveyAt,
      }))
      .sort((a, b) => b.count - a.count);
  }, [pins, interviewers]);

  // Filtrado reactivo según texto ingresado en el buscador
  const cleanSearchQuery = searchQuery.trim().toLowerCase()
    .replace(/^departamento:\s*/i, '')
    .replace(/^municipio:\s*/i, '')
    .replace(/^encuestador:\s*/i, '')
    .trim();

  const filteredDepartamentos = useMemo(() => {
    if (!cleanSearchQuery) return surveyedDepartamentos;
    return surveyedDepartamentos.filter((d) => d.name.toLowerCase().includes(cleanSearchQuery));
  }, [surveyedDepartamentos, cleanSearchQuery]);

  const filteredMunicipios = useMemo(() => {
    if (!cleanSearchQuery) return surveyedMunicipios;
    return surveyedMunicipios.filter(
      (m) =>
        m.name.toLowerCase().includes(cleanSearchQuery) ||
        m.departamento.toLowerCase().includes(cleanSearchQuery)
    );
  }, [surveyedMunicipios, cleanSearchQuery]);

  const filteredEncuestadores = useMemo(() => {
    if (!cleanSearchQuery) return surveyedEncuestadores;
    return surveyedEncuestadores.filter(
      (e) =>
        e.name.toLowerCase().includes(cleanSearchQuery) ||
        e.municipiosList.some((m) => m.toLowerCase().includes(cleanSearchQuery)) ||
        e.departamentosList.some((d) => d.toLowerCase().includes(cleanSearchQuery))
    );
  }, [surveyedEncuestadores, cleanSearchQuery]);

  const handleSelectFilterItem = (filter: VotalityFilterSelection) => {
    setSearchQuery(filter.label);
    setIsSearchFocused(false);
    if (onApplyFilter) {
      onApplyFilter(filter);
    }
  };

  const handleClearFilter = () => {
    setSearchQuery('');
    setIsSearchFocused(false);
    if (onApplyFilter) {
      onApplyFilter(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      e.preventDefault();
      setIsSearchFocused(false);
      onGeocodeSearch(searchQuery);
    }
    if (e.key === 'Escape') {
      setIsSearchFocused(false);
    }
  };

  return (
    <header className="relative z-30 w-full bg-[#000000] border-b border-[#262626] text-[#FFFFFF] font-sans antialiased select-none">
      <div className="border-b border-neutral-800 bg-neutral-950 px-4 py-2 text-sm md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-bold text-white">Votality</span>
          {projectName && <span className="truncate border-l border-neutral-700 pl-2 text-neutral-300">{projectName}</span>}
        </div>
      </div>

      {/* Main Navbar */}
      <div className="min-h-14 px-3 md:px-6 flex items-center justify-between gap-1.5 sm:gap-4">
        {onOpenTutorial && (
          <button
            type="button"
            onClick={onOpenTutorial}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <PlayCircle aria-hidden="true" className="hidden size-4 text-emerald-400 sm:block" />
            Ayuda
          </button>
        )}

        {/* Center: Filtro con solo 3 opciones: Departamentos, Municipios y Encuestadores */}
        <div id="barra-filtro" ref={searchRef} className="relative min-w-0 flex-1 max-w-xl">
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => setIsSearchFocused(!isSearchFocused)}
              className="absolute left-2.5 p-1 text-[#888888] hover:text-[#FFFFFF] cursor-pointer z-10 transition-colors"
              title="Filtro de Departamentos, Municipios y Encuestadores"
            >
              <Filter className={`w-4 h-4 ${activeFilter ? 'text-[#00FF85]' : 'text-[#888888]'}`} />
            </button>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setIsSearchFocused(true)}
              aria-label="Buscar en el mapa"
              placeholder="Buscar en el mapa"
              className={`w-full bg-[#111111] hover:bg-[#161616] focus:bg-[#000000] text-[#FFFFFF] placeholder-neutral-400 min-h-11 text-sm pl-9 pr-9 py-2 border ${
                activeFilter
                  ? 'border-[#00FF85] text-[#00FF85] font-semibold'
                  : 'border-[#333333] focus:border-[#FFFFFF]'
              } rounded-sm transition-all focus:outline-none`}
            />
            {(searchQuery || activeFilter) && (
              <button
                onClick={handleClearFilter}
                className="absolute right-2.5 text-[#777777] hover:text-[#FFFFFF] cursor-pointer p-0.5"
                title="Quitar filtro y mostrar todos los pines"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Dropdown del Filtro: Departamentos, Municipios y Encuestadores */}
          {isSearchFocused && (
            <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#000000] border-2 border-[#333333] rounded-sm shadow-2xl overflow-hidden z-[2000] max-h-[75vh] flex flex-col font-sans">
              {searchQuery.trim() && (
                <button type="button" className="border-b border-white/15 px-3 py-2 text-left text-xs hover:bg-white/10"
                  onClick={() => { setIsSearchFocused(false); onGeocodeSearch(searchQuery); }}>
                  Buscar en el mapa
                </button>
              )}
              {/* Header con Pestañas de las 3 Opciones */}
              <div className="p-2.5 bg-[#0d0d0d] border-b border-[#222222] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setFilterTab('todos')}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer ${
                      filterTab === 'todos'
                        ? 'bg-[#FFFFFF] text-[#000000]'
                        : 'bg-[#181818] text-[#888888] hover:text-[#FFFFFF]'
                    }`}
                  >
                    Todo ({surveyedDepartamentos.length + surveyedMunicipios.length + surveyedEncuestadores.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('departamentos')}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer flex items-center gap-1 ${
                      filterTab === 'departamentos'
                        ? 'bg-[#00FF85] text-[#000000]'
                        : 'bg-[#181818] text-[#888888] hover:text-[#FFFFFF]'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>Departamentos ({surveyedDepartamentos.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('municipios')}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer flex items-center gap-1 ${
                      filterTab === 'municipios'
                        ? 'bg-[#00FF85] text-[#000000]'
                        : 'bg-[#181818] text-[#888888] hover:text-[#FFFFFF]'
                    }`}
                  >
                    <Building className="w-3 h-3" />
                    <span>Municipios ({surveyedMunicipios.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('encuestadores')}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer flex items-center gap-1 ${
                      filterTab === 'encuestadores'
                        ? 'bg-[#00FF85] text-[#000000]'
                        : 'bg-[#181818] text-[#888888] hover:text-[#FFFFFF]'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Encuestadores ({surveyedEncuestadores.length})</span>
                  </button>
                </div>
                <span className="text-[10px] font-mono text-[#555555] hidden sm:inline">ESC cerrar</span>
              </div>

              {/* Contenido scrolleable con los 3 bloques */}
              <div className="overflow-y-auto p-3 space-y-4 max-h-[60vh] divide-y divide-[#1a1a1a]">
                {/* 1. DEPARTAMENTOS ENCUESTADOS */}
                {(filterTab === 'todos' || filterTab === 'departamentos') && (
                  <div className="pt-2 first:pt-0">
                    <div className="flex items-center justify-between pb-1.5 border-b border-[#222222]">
                      <div className="flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider text-[#00FF85]">
                        <Compass className="w-3.5 h-3.5 text-[#00FF85]" />
                        <span>DEPARTAMENTOS ENCUESTADOS ({filteredDepartamentos.length})</span>
                      </div>
                      <span className="text-[10px] font-mono text-[#666666]">Haz clic para filtrar</span>
                    </div>

                    {filteredDepartamentos.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                        {filteredDepartamentos.map((dep) => (
                          <div
                            key={dep.name}
                            onClick={() => handleSelectFilterItem({
                              type: 'departamento',
                              value: dep.name,
                              label: `Departamento: ${dep.name}`,
                            })}
                            className="p-2.5 bg-[#0a0a0a] hover:bg-[#161616] border border-[#262626] hover:border-[#00FF85] rounded-sm transition-all cursor-pointer flex items-center justify-between group active:scale-[0.99]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-sm bg-[#141414] border border-[#2f2f2f] flex items-center justify-center shrink-0 group-hover:border-[#00FF85]">
                                <Compass className="w-3.5 h-3.5 text-white group-hover:text-[#00FF85] transition-colors" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-xs text-white group-hover:text-[#00FF85] transition-colors truncate">
                                  {dep.name}
                                </div>
                                <div className="text-[10px] font-mono text-[#777777]">
                                  {dep.municipiosCount} {dep.municipiosCount === 1 ? 'municipio' : 'municipios'}
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-xs bg-[#111111] border border-[#333333] text-[#00FF85]">
                              {dep.count} {dep.count === 1 ? 'Pin' : 'Pines'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-2.5 text-center text-xs font-mono text-[#666666]">
                        No se encontraron departamentos encuestados.
                      </div>
                    )}
                  </div>
                )}

                {/* 2. MUNICIPIOS ENCUESTADOS */}
                {(filterTab === 'todos' || filterTab === 'municipios') && (
                  <div className="pt-3">
                    <div className="flex items-center justify-between pb-1.5 border-b border-[#222222]">
                      <div className="flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider text-[#00FF85]">
                        <Building className="w-3.5 h-3.5 text-[#00FF85]" />
                        <span>MUNICIPIOS ENCUESTADOS ({filteredMunicipios.length})</span>
                      </div>
                      <span className="text-[10px] font-mono text-[#666666]">Haz clic para filtrar</span>
                    </div>

                    {filteredMunicipios.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                        {filteredMunicipios.map((mun) => (
                          <div
                            key={`${mun.name}__${mun.departamento}`}
                            onClick={() => handleSelectFilterItem({
                              type: 'municipio',
                              value: mun.name,
                              label: `Municipio: ${mun.name}`,
                            })}
                            className="p-2.5 bg-[#0a0a0a] hover:bg-[#161616] border border-[#262626] hover:border-[#00FF85] rounded-sm transition-all cursor-pointer flex items-center justify-between group active:scale-[0.99]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-sm bg-[#141414] border border-[#2f2f2f] flex items-center justify-center shrink-0 group-hover:border-[#00FF85]">
                                <Building className="w-3.5 h-3.5 text-white group-hover:text-[#00FF85] transition-colors" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-xs text-white group-hover:text-[#00FF85] transition-colors truncate">
                                  {mun.name}
                                </div>
                                <div className="text-[10px] font-mono text-[#777777] truncate">
                                  {mun.departamento || 'Colombia'}
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-xs bg-[#111111] border border-[#333333] text-[#00FF85]">
                              {mun.count} {mun.count === 1 ? 'Pin' : 'Pines'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-2.5 text-center text-xs font-mono text-[#666666]">
                        No se encontraron municipios encuestados.
                      </div>
                    )}
                  </div>
                )}

                {/* 3. ENCUESTADORES (Card UI con nombres, pines e información) */}
                {(filterTab === 'todos' || filterTab === 'encuestadores') && (
                  <div className="pt-3">
                    <div className="flex items-center justify-between pb-1.5 border-b border-[#222222]">
                      <div className="flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider text-[#00FF85]">
                        <Users className="w-3.5 h-3.5 text-[#00FF85]" />
                        <span>ENCUESTADORES · EQUIPO DE CAMPO ({filteredEncuestadores.length})</span>
                      </div>
                      <span className="text-[10px] font-mono text-[#666666]">Haz clic para ver sus pines</span>
                    </div>

                    {filteredEncuestadores.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2.5 mt-2">
                        {filteredEncuestadores.map((enc) => {
                          const initials = enc.name
                            .split(' ')
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((n) => n[0])
                            .join('')
                            .toUpperCase() || 'EN';

                          const lastDateFormatted = enc.lastSurveyAt
                            ? new Date(enc.lastSurveyAt).toLocaleDateString('es-CO', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              })
                            : null;

                          return (
                            <div
                              key={enc.id || enc.name}
                              onClick={() => handleSelectFilterItem({
                                type: 'encuestador',
                                value: enc.name,
                                label: `Encuestador: ${enc.name}`,
                              })}
                              className="p-3 bg-[#0a0a0a] hover:bg-[#121212] border border-[#2a2a2a] hover:border-[#00FF85] rounded-sm transition-all cursor-pointer group shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 active:scale-[0.99]"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="relative shrink-0 w-9 h-9 rounded-full bg-[#181818] border border-[#383838] group-hover:border-[#00FF85] flex items-center justify-center font-mono font-bold text-xs text-white uppercase transition-colors">
                                  {initials}
                                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#00FF85] border-2 border-black" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-sm text-white group-hover:text-[#00FF85] transition-colors truncate">
                                      {enc.name}
                                    </span>
                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-xs bg-[#1a1a1a] text-[#888888] border border-[#333333]">
                                      ENCUESTADOR
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#999999] font-mono">
                                    {enc.municipiosList.length > 0 ? (
                                      <span className="flex items-center gap-1 text-[#aaaaaa]">
                                        <MapPin className="w-3 h-3 text-[#00FF85]" />
                                        {enc.municipiosList.join(', ')}
                                      </span>
                                    ) : (
                                      <span className="text-[#666666]">Sin municipios registrados aún</span>
                                    )}
                                    {lastDateFormatted && (
                                      <span className="text-[#666666] hidden sm:inline">
                                        • {lastDateFormatted}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#1a1a1a]">
                                <div className="text-right">
                                  <div className="text-xs font-mono font-bold text-[#00FF85]">
                                    {enc.count} {enc.count === 1 ? 'Pin' : 'Pines'}
                                  </div>
                                  <div className="text-[10px] font-mono text-[#777777]">
                                    {enc.respondentsCount} {enc.respondentsCount === 1 ? 'encuesta' : 'encuestas'}
                                  </div>
                                </div>
                                <span className="px-2.5 py-1.5 bg-[#171717] group-hover:bg-[#00FF85] group-hover:text-black text-white text-[10px] font-mono font-bold uppercase tracking-wider rounded-xs transition-colors flex items-center gap-1">
                                  <span>Ver Pines</span>
                                  <ArrowRight className="w-3 h-3" />
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-2.5 text-center text-xs font-mono text-[#666666]">
                        No se encontraron encuestadores.
                      </div>
                    )}
                  </div>
                )}

                {/* Si no hay encuestas registradas en el sistema */}
                {pins.length === 0 && (
                  <div className="p-6 text-center text-xs font-mono text-[#888888] flex flex-col items-center justify-center gap-2">
                    <Filter className="w-6 h-6 text-[#555555]" />
                    <div className="font-bold text-white">No hay encuestas registradas para filtrar</div>
                    <div className="text-[11px] text-[#666666] max-w-sm">
                      Realice encuestas en campo o pulse "Marcar mi ubicación" para ver aquí los Departamentos, Municipios y Encuestadores con sus respectivos pines.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Botón Landing/Planes, Botón Crear/Editar y Botón de Perfil */}
        <div className="flex items-center gap-2">
          {/* Botón Ir a Página de Inicio (Disponible en todas las cuentas) */}
          <button
            id="btn-ir-landing-page"
            onClick={onNavigateToLanding || (() => (window.location.href = '/'))}
            className="flex items-center gap-1.5 px-3 py-2 bg-[#000000] hover:bg-[#151515] text-[#e0e0e0] hover:text-[#00FF85] border border-[#444444] hover:border-[#00FF85]/80 text-xs font-mono uppercase tracking-wider font-semibold transition-all rounded-sm cursor-pointer shadow-sm active:scale-95"
            title="Ir a la página de inicio para revisar o cambiar de plan"
          >
            <Compass className="w-3.5 h-3.5 text-[#00FF85]" />
            <span className="hidden sm:inline">Página Inicio</span>
            <span className="sm:hidden">Inicio</span>
          </button>

          {!isEncuestador && (
            <button
              id="btn-crear-editar"
              onClick={onOpenFormEditor}
              className="flex items-center gap-2 px-3 py-2 bg-[#000000] hover:bg-[#FFFFFF] hover:text-[#000000] border border-[#444444] hover:border-[#FFFFFF] text-xs font-mono uppercase tracking-wider font-semibold transition-all rounded-sm cursor-pointer shadow-sm active:scale-95"
              title="Crear o configurar preguntas personalizadas del formulario base"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Crear/Editar</span>
            </button>
          )}

          {/* Profile Icon & Dropdown Modal */}
          <div
            ref={profileRef}
            className="relative"
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !isProfileOpen) return;
              setIsProfileOpen(false);
              profileTriggerRef.current?.focus();
            }}
          >
            <button
              ref={profileTriggerRef}
              id="btn-perfil-trigger"
              onClick={() => setIsProfileOpen(!isProfileOpen)}
              className={`flex items-center gap-2 p-2 rounded-sm border transition-all cursor-pointer ${
                isProfileOpen
                  ? 'bg-[#FFFFFF] text-[#000000] border-[#FFFFFF]'
                  : 'bg-[#000000] text-[#FFFFFF] border-[#444444] hover:border-[#FFFFFF]'
              }`}
              aria-expanded={isProfileOpen}
              aria-controls={isProfileOpen ? "modal-perfil" : undefined}
              aria-label="Perfil y plan"
            >
              <User className="w-4 h-4" />
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

          {/* Profile Modal / Dropdown */}
          {isProfileOpen && (
            <div
              id="modal-perfil"
              className="absolute right-0 top-full mt-2 max-h-[calc(100dvh-7rem)] w-[min(25rem,calc(100vw-1.5rem))] overflow-y-auto bg-[#000000] border border-[#FFFFFF] rounded-sm shadow-2xl p-4 text-xs font-sans z-50 animate-in fade-in slide-in-from-top-2 duration-150"
            >
              {/* Header: Personal Info */}
              <div className="pb-3 border-b border-[#262626] flex items-start justify-between">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#888888] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85]"></span>
                    Cuenta Autenticada
                  </div>
                  <div className="text-sm font-bold text-[#FFFFFF] mt-0.5">{userName}</div>
                  <div className="text-xs text-[#999999] font-mono mt-0.5">{userEmail}</div>
                </div>
                <button
                  onClick={onLogout}
                  className="p-1.5 hover:bg-[#1a1a1a] text-[#888888] hover:text-[#FFFFFF] rounded-sm transition-colors cursor-pointer"
                  title="Cerrar sesión"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>

              {/* BLOQUE DESTACADO: ROL DEL USUARIO Y LICENCIA ADQUIRIDA */}
              <div className="mt-3 p-3 bg-[#0a0a0a] border border-[#222222] rounded-sm space-y-3">
                {/* 1. Indicador de Rol */}
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#888888]">
                    Rol del Usuario:
                  </div>
                  {isEncuestador ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold uppercase bg-[#002B36] text-[#2AA198] border border-[#2AA198]/50 shadow-[0_0_8px_rgba(42,161,152,0.25)]">
                      <KeyRound className="w-3 h-3" />
                      Encuestador
                    </span>
                  ) : isAdmin ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold uppercase bg-[#003820] text-[#00FF85] border border-[#00FF85]/50 shadow-[0_0_8px_rgba(0,255,133,0.25)]">
                      <Shield className="w-3 h-3" />
                      Administrador
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold uppercase bg-[#181818] text-[#cccccc] border border-[#444444]">
                      <User className="w-3 h-3" />
                      Usuario Básico
                    </span>
                  )}
                </div>

                <section aria-labelledby="profile-plan-heading" className="space-y-2 border-t border-neutral-800 pt-3 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <h3 id="profile-plan-heading" className="font-semibold text-white">{planTitle}</h3>
                    <p className="text-neutral-200 tabular-nums">{planPrice}</p>
                  </div>
                  {isEncuestador ? (
                    <p className="text-neutral-300">Puedes registrar encuestas para tu equipo.</p>
                  ) : (
                    <p className="text-neutral-300">
                      Hasta {currentPlan.maxPins.toLocaleString('es-CO')} lugares en el mapa
                      {isFree ? ' · Uso individual con anuncios' : ` · Hasta ${currentPlan.maxInterviewers} encuestadores`}
                    </p>
                  )}
                  {dataPolicy && (
                    <details className="text-neutral-300">
                      <summary className="min-h-10 w-fit cursor-pointer rounded-sm py-2 text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400">
                        Vigencia y copia de tus datos
                      </summary>
                      <p className="pb-2 leading-relaxed">{dataPolicy}</p>
                    </details>
                  )}
                  {!isEncuestador && (
                    <button
                      type="button"
                      onClick={() => {
                        profileTriggerRef.current?.focus();
                        setIsProfileOpen(false);
                        onOpenUpgradeModal();
                      }}
                      className={`min-h-11 w-full rounded-md border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                        isFree ? 'border-amber-300 bg-amber-300 text-black hover:bg-amber-200'
                          : 'border-neutral-600 bg-neutral-900 text-white hover:bg-neutral-800'
                      }`}
                    >
                      {isFree ? 'Elegir Premium' : 'Comparar licencias de campaña'}
                    </button>
                  )}
                </section>
              </div>

              {/* ROLE SPECIFIC VIEW: ADMIN (Campaña Comunal, Municipal, Departamental) */}
              <div
                id="perfil-admin-section"
                style={{ display: isAdmin ? 'block' : 'none' }}
                className="mt-3 space-y-3"
              >
                {/* Módulo Simplificado de Entrevistadores: Enlace en Espera y Lista Activa */}
                <ModuloEntrevistadores
                  sessionToken={sessionToken}
                  tipoPlan={planTitle}
                  limiteCupos={currentPlan.maxInterviewers}
                  onNavigateToJoin={onNavigateToJoin}
                />
              </div>

              {/* ROLE SPECIFIC VIEW: ENCUESTADOR */}
              <div
                id="perfil-encuestador-section"
                style={{ display: isEncuestador ? 'block' : 'none' }}
                className="mt-3 space-y-3 font-mono"
              >
                <div className="p-3 bg-[#111111] border border-[#262626] rounded-sm space-y-2">
                  <div className="text-[10px] uppercase text-[#888888] flex items-center justify-between">
                    <span>Director / Administrador</span>
                    <span className="text-[9px] text-[#00FF85] font-bold">LÍDER DE EQUIPO</span>
                  </div>
                  <div className="text-sm font-bold text-white flex items-center gap-1.5 font-sans">
                    <User className="w-4 h-4 text-[#00FF85]" />
                    <span>{currentUser?.adminName || localStorage.getItem('votality_encuestador_admin_name') || 'Administrador de Campaña'}</span>
                  </div>
                  <div className="text-[10px] text-[#777777] italic">
                    (Correo del administrador reservado por privacidad)
                  </div>
                  {projectName && (
                    <div className="text-[11px] text-[#00FF85] pt-1 border-t border-[#1f1f1f]">
                      Campaña: {projectName}
                    </div>
                  )}
                </div>

                {/* Otros encuestadores del equipo */}
                <div className="p-3 bg-[#111111] border border-[#262626] rounded-sm space-y-2">
                  <div className="text-[10px] uppercase text-[#888888] flex items-center justify-between">
                    <span>Compañeros de Equipo ({interviewers.length})</span>
                    <Users className="w-3.5 h-3.5 text-white" />
                  </div>
                  {interviewers.length > 0 ? (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {interviewers.map((i) => (
                        <div key={i.id} className="text-[11px] text-[#cccccc] flex items-center justify-between py-1 border-b border-[#1c1c1c] last:border-0">
                          <span className="truncate">{i.name}</span>
                          <span className="text-[10px] text-[#00FF85] font-bold shrink-0">{i.totalSurveys || 0} pines</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#777777]">
                      Eres el único encuestador registrado actualmente en este equipo.
                    </div>
                  )}
                </div>

                <button
                  onClick={onLogout}
                  className="w-full py-2 px-3 bg-[#000000] hover:bg-[#FFFFFF] text-[#FFFFFF] hover:text-[#000000] border border-[#444444] hover:border-[#FFFFFF] text-xs font-mono uppercase tracking-wider transition-all rounded-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Cerrar Sesión</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>

      {/* Modal de Historial y Generación de Enlaces de Invitación de Un Solo Uso */}
      <VotalityInvitationsModal
        isOpen={isInvitationsModalOpen}
        onClose={() => setIsInvitationsModalOpen(false)}
        adminTier={adminTier}
        activeInterviewersCount={activeInterviewersCount}
        maxInterviewers={currentPlan.maxInterviewers}
        onNavigateToJoin={onNavigateToJoin}
        sessionToken={sessionToken}
      />
    </header>
  );
};

