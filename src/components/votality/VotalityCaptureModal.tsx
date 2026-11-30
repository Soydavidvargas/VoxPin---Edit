import React, { useState, useEffect, useRef, useMemo } from 'react';
import L from 'leaflet';
import {
  X,
  MapPin,
  AlertTriangle,
  Send,
  Crosshair,
  Loader2,
  CheckCircle,
  AlertCircle,
  HelpCircle,
  Layers,
  ChevronDown,
  Building,
  Search,
  Sparkles,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { CensusSectorData, FormField, SurveyRecord, SurveyTemplate } from '../../types/votality';
import { DEFAULT_HABEAS_DATA_TEXT } from '../../data/votalityMock';
import {
  COLOMBIA_DEPARTAMENTOS,
  COLOMBIA_MUNICIPIOS,
  COLOMBIA_BARRIOS,
  normalizeNeighborhood,
  normalizeMunicipalName,
  fetchReverseGeocode,
  reverseGeocodeLocal,
} from '../../data/colombiaTerritoryData';
import { solicitarUbicacionGPS, obtenerUbicacionExacta } from '../../utils/geolocation';
import {
  StructuredAddressInput,
  CascadeGeocodeResult,
  GeocodeCandidate,
  PrecisionLevel,
} from '../../services/geocodingTypes';
import { buildNormalizedAddress, geocodeCascade } from '../../services/geocodingService';
import { useBarriosCatalog } from '../../utils/useBarriosCatalog';
import {
  formatToDianAddress,
  parseColombianAddress,
} from '../../utils/addressParser';

const createDraggableMiniPinIcon = (precision: PrecisionLevel = 'EXACTA') => {
  const pinColor =
    precision === 'EXACTA'
      ? '#10b981'
      : precision === 'APROXIMADA'
        ? '#f59e0b'
        : '#ef4444';

  const svg = `
    <svg width="32" height="44" viewBox="0 0 32 44" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 4px 10px rgba(0,0,0,0.85));">
      <path d="M16 2C8.26801 2 2 8.26801 2 16C2 26.5 16 42 16 42C16 42 30 26.5 30 16C30 8.26801 23.732 2 16 2Z" 
            fill="${pinColor}" 
            stroke="#FFFFFF" 
            stroke-width="2.5" 
            stroke-linejoin="round"/>
      <circle cx="16" cy="16" r="6" fill="#000000" stroke="#FFFFFF" stroke-width="1.8"/>
      <circle cx="16" cy="16" r="2.5" fill="#FFFFFF"/>
    </svg>
  `;

  return L.divIcon({
    className: 'interactive-draggable-modal-pin',
    html: `
      <div style="position: relative; width: 32px; height: 44px; display: flex; align-items: center; justify-content: center; cursor: grab;">
        ${svg}
      </div>
    `,
    iconSize: [32, 44],
    iconAnchor: [16, 42],
    popupAnchor: [0, -40],
  });
};

interface VotalityCaptureModalProps {
  fields: FormField[];
  templates?: SurveyTemplate[];
  activeTemplateId?: string;
  activeSector?: CensusSectorData;
  onSaveSurvey: (newSurvey: Omit<SurveyRecord, 'id' | 'createdAt'>, plantillaId?: string) => void | Promise<void>;
  onClose: () => void;
  surveyorName: string;
  surveyorId: string;
  sessionToken?: string;
  initialLat?: number;
  initialLng?: number;
  initialAddress?: string;
}

function isValidSurveyCoordinates(lat: number, lng: number) {
  return lat >= -4.3 && lat <= 13.5 && lng >= -81.8 && lng <= -66.8;
}

function splitColombianAddressToInputs(text: string): { tipo: string; num: string } {
  const parsed = parseColombianAddress(text.split(',')[0]);
  const tipo = parsed.tipo_via || 'Calle';
  const normalized = parsed.eje_geocodificacion;
  return {
    tipo,
    num: normalized.toLowerCase().startsWith(tipo.toLowerCase() + ' ')
      ? normalized.slice(tipo.length + 1)
      : normalized,
  };
}

export const VotalityCaptureModal: React.FC<VotalityCaptureModalProps> = ({
  fields,
  templates,
  activeTemplateId,
  activeSector,
  onSaveSurvey,
  onClose,
  surveyorName,
  surveyorId,
  sessionToken,
  initialLat,
  initialLng,
  initialAddress,
}) => {
  // Selector dinámico de plantilla creada
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    if (activeTemplateId) return activeTemplateId;
    const active = (templates || []).find((t) => t.activa);
    return active ? active.id : (templates && templates[0] ? templates[0].id : '');
  });

  const selectedTemplate = useMemo(() => {
    return (templates || []).find((t) => t.id === selectedTemplateId) || (templates && templates[0]) || null;
  }, [templates, selectedTemplateId]);

  // Sincronizar plantilla seleccionada si cambia activeTemplateId o templates
  useEffect(() => {
    if (activeTemplateId) {
      setSelectedTemplateId(activeTemplateId);
    } else if (templates && templates.length > 0 && !templates.some((t) => t.id === selectedTemplateId)) {
      const active = templates.find((t) => t.activa);
      setSelectedTemplateId(active ? active.id : templates[0].id);
    }
  }, [activeTemplateId, templates]);

  // Campos efectivos provenientes de la plantilla seleccionada o fallback a props
  const effectiveFields: FormField[] = useMemo(() => {
    if (selectedTemplate?.campos && selectedTemplate.campos.length > 0) {
      return selectedTemplate.campos;
    }
    return fields || [];
  }, [selectedTemplate, fields]);

  // Cédula de Ciudadanía nativa
  const [cedula, setCedula] = useState('');
  const cedulaField = useMemo(() => {
    return effectiveFields.find((f) => f.id === 'cedula');
  }, [effectiveFields]);
  const isCedulaRequired = Boolean(cedulaField?.obligatorio ?? cedulaField?.required ?? true);
  const isCedulaValid = !isCedulaRequired || cedula.trim().length >= 4;

  // Cláusula legal de Habeas Data (Ley 1581) de la plantilla
  const habeasDataTexto = useMemo(() => {
    return (
      selectedTemplate?.clausula_habeas_data ||
      selectedTemplate?.habeasData?.textoLegal ||
      DEFAULT_HABEAS_DATA_TEXT
    );
  }, [selectedTemplate]);
  const [habeasDataAceptado, setHabeasDataAceptado] = useState(false);
  // Datos Personales del Encuestado (Dividido en Primer Nombre, Segundo Nombre, Primer Apellido, Segundo Apellido y Alias)
  const [primerNombre, setPrimerNombre] = useState('');
  const [segundoNombre, setSegundoNombre] = useState('');
  const [primerApellido, setPrimerApellido] = useState('');
  const [segundoApellido, setSegundoApellido] = useState('');
  const [alias, setAlias] = useState('');

  // Validación de Nombres y Apellidos:
  // Regla estricta: Es obligatorio colocar primer nombre y primer apellido para poder guardar si o si
  const isPrimerNombreValid = primerNombre.trim().length >= 2;
  const isPrimerApellidoValid = primerApellido.trim().length >= 2;
  const isNombreValid = isPrimerNombreValid && isPrimerApellidoValid;

  // Nombre consolidado para identificación en el mapa y registro de encuesta
  const fullPersonName = useMemo(() => {
    const parts = [
      primerNombre.trim(),
      segundoNombre.trim(),
      primerApellido.trim(),
      segundoApellido.trim(),
    ].filter(Boolean);
    const base = parts.join(' ');
    if (alias.trim()) {
      return base ? `${base} (${alias.trim()})` : alias.trim();
    }
    return base;
  }, [primerNombre, segundoNombre, primerApellido, segundoApellido, alias]);

  // Coordenadas iniciales (Ubicación actual o sector activo)
  const initialCoordLat = initialLat ?? activeSector?.center?.[0] ?? 4.6097;
  const initialCoordLng = initialLng ?? activeSector?.center?.[1] ?? -74.0817;

  // Detección territorial automática instantánea (<1ms) según la ubicación donde se encuentre
  const initialGeo = useMemo(() => {
    return reverseGeocodeLocal(initialCoordLat, initialCoordLng);
  }, [initialCoordLat, initialCoordLng]);

  // Nomenclatura Vial y Dirección: Detección automática según ubicación donde esté el usuario
  const [departamento, setDepartamento] = useState<string>(
    initialLat !== undefined
      ? (initialGeo.departamento || 'Bogotá D.C.')
      : (activeSector?.department || initialGeo.departamento || 'Bogotá D.C.')
  );
  const [municipio, setMunicipio] = useState<string>(
    initialLat !== undefined
      ? (initialGeo.municipio || 'Bogotá')
      : (activeSector?.municipality || initialGeo.municipio || 'Bogotá')
  );
  const [barrio, setBarrio] = useState<string>('');
  const [tipoVia, setTipoVia] = useState<string>('Calle');
  const [numeroVia, setNumeroVia] = useState<string>(''); // Casilla Verde donde se escribe "23 # 6-13", "23 6-13", etc.

  // Opciones simplificadas / ocultas (opcional)
  const [showOpcionesOcultas, setShowOpcionesOcultas] = useState(false);
  const [letraVia, setLetraVia] = useState<string>('');
  const [bis, setBis] = useState<boolean>(false);
  const [cuadranteVia, setCuadranteVia] = useState<string>('');
  const [complemento, setComplemento] = useState<string>('');

  // Validación de Ubicación y Dirección
  const [isGpsMarked, setIsGpsMarked] = useState(false);
  const [fuenteUbicacion, setFuenteUbicacion] = useState<'gps' | 'direccion' | 'ajuste_manual'>('direccion');
  const locationRevision = useRef(0);
  const selectAddressLocation = () => {
    locationRevision.current++;
    setFuenteUbicacion('direccion');
    setIsGpsMarked(false);
    setErrorMsg(null);
  };
  const isDireccionValid = numeroVia.trim().length >= 2;

  const { names: availableBarrios, loading: isBarrioSearching } = useBarriosCatalog(municipio, departamento);
  const filteredBarrios = useMemo(() => {
    const query = normalizeNeighborhood(barrio);
    return availableBarrios.filter((name) => normalizeNeighborhood(name).includes(query));
  }, [availableBarrios, barrio]);

  const handleSelectBarrio = (value: string) => {
    if (value === barrio) return;
    selectAddressLocation();
    setBarrio(value);
  };

  // Respuestas dinámicas
  const [customAnswers, setCustomAnswers] = useState<Record<string, any>>({});

  // Preguntas personalizadas adicionales de la plantilla (excluyendo los 3 campos nativos: nombre, cedula, direccion)
  const customFields = useMemo(() => {
    return effectiveFields.filter(
      (f) =>
        !f.isDefault &&
        !f.nativo &&
        f.id !== 'nombre' &&
        f.id !== 'cedula' &&
        f.id !== 'direccion'
    );
  }, [effectiveFields]);

  // Carrusel de pasos dinámico: Paso 0 (Datos Personales), Paso 1 (Ubicación), Pasos 2..N (Preguntas Personalizadas una por una)
  const [currentStep, setCurrentStep] = useState(0);
  const totalSteps = 2 + customFields.length;
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(currentStep);

  useEffect(() => {
    if (previousStep.current !== currentStep) {
      previousStep.current = currentStep;
      stepHeadingRef.current?.focus();
    }
    if (currentStep >= totalSteps) {
      setCurrentStep(Math.max(0, totalSteps - 1));
    }
    if (currentStep === 1) {
      setTimeout(() => {
        miniMapInstanceRef.current?.invalidateSize();
      }, 60);
    }
  }, [totalSteps, currentStep]);

  // Coordenadas y Estado del Pin (Centrado inicial en el sector activo en el mapa)
  const [lat, setLat] = useState<number>(() => initialCoordLat);
  const [lng, setLng] = useState<number>(() => initialCoordLng);
  const [isPinConfirmed, setIsPinConfirmed] = useState(false);

  // Estado del Motor en Cascada (Pasos 2, 3 y 4)
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [resolvedAddressKey, setResolvedAddressKey] = useState<string | null>(null);
  const [cascadeResult, setCascadeResult] = useState<CascadeGeocodeResult | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<GeocodeCandidate | null>(null);
  const [gpsData, setGpsData] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [isGpsActive, setIsGpsActive] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  // Vistas de UI
  const [mapType, setMapType] = useState<'streets' | 'satellite'>('streets');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveSurvey = async (survey: Omit<SurveyRecord, 'id' | 'createdAt'>) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      await onSaveSurvey(survey, selectedTemplate?.id);
      onClose();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'No se pudo guardar la encuesta. Intenta de nuevo.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Referencias para Mini-Mapa Leaflet Real Interactivo
  const miniMapContainerRef = useRef<HTMLDivElement>(null);
  const miniMapInstanceRef = useRef<L.Map | null>(null);
  const miniMapMarkerRef = useRef<L.Marker | null>(null);
  const streetsLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);

  // Inicialización del Mini-Mapa Leaflet Real
  useEffect(() => {
    if (!miniMapContainerRef.current) return;

    if (!miniMapInstanceRef.current) {
      const map = L.map(miniMapContainerRef.current, {
        center: [lat, lng],
        zoom: 18,
        minZoom: 6,
        maxZoom: 20,
        zoomControl: false,
        attributionControl: false,
      });

      L.control.zoom({ position: 'bottomright' }).addTo(map);

      const streetsLayer = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        maxZoom: 20,
      }).addTo(map);
      streetsLayerRef.current = streetsLayer;

      const satLayer = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        maxZoom: 20,
      });
      satelliteLayerRef.current = satLayer;

      // Marcador 100% Arrastrable a Voluntad
      const marker = L.marker([lat, lng], {
        draggable: true,
        icon: createDraggableMiniPinIcon(selectedCandidate?.precision || 'EXACTA'),
        autoPan: true,
      }).addTo(map);

      marker.bindTooltip('Arrastra el pin hasta la puerta exacta', {
        permanent: false,
        direction: 'top',
        offset: [0, -38],
      });

      marker.on('dragend', () => {
        locationRevision.current++;
        const pos = marker.getLatLng();
        const newLat = Number(pos.lat.toFixed(6));
        const newLng = Number(pos.lng.toFixed(6));
        setLat(newLat);
        setLng(newLng);
        setFuenteUbicacion('ajuste_manual');
        setIsPinConfirmed(false);

        // Ajustar automáticamente departamento y municipio según la nueva ubicación arrastrada
        const rev = reverseGeocodeLocal(newLat, newLng);
        if (rev) {
          if (rev.departamento) setDepartamento(rev.departamento);
          if (rev.municipio) setMunicipio(rev.municipio);
          if (rev.barrio && !barrio) setBarrio(rev.barrio);
        }
      });

      map.on('click', (e) => {
        locationRevision.current++;
        marker.setLatLng(e.latlng);
        const newLat = Number(e.latlng.lat.toFixed(6));
        const newLng = Number(e.latlng.lng.toFixed(6));
        setLat(newLat);
        setLng(newLng);
        setFuenteUbicacion('ajuste_manual');
        setIsPinConfirmed(false);

        // Ajustar automáticamente departamento y municipio según el punto clickeado
        const rev = reverseGeocodeLocal(newLat, newLng);
        if (rev) {
          if (rev.departamento) setDepartamento(rev.departamento);
          if (rev.municipio) setMunicipio(rev.municipio);
          if (rev.barrio && !barrio) setBarrio(rev.barrio);
        }
      });

      miniMapMarkerRef.current = marker;
      miniMapInstanceRef.current = map;

      // Invalidador de tamaño con ResizeObserver y timers para asegurar renderizado inmediato de tiles
      const resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(miniMapContainerRef.current);

      setTimeout(() => map.invalidateSize(), 100);
      setTimeout(() => map.invalidateSize(), 350);
      setTimeout(() => map.invalidateSize(), 700);

      return () => {
        resizeObserver.disconnect();
        if (miniMapInstanceRef.current) {
          miniMapInstanceRef.current.remove();
          miniMapInstanceRef.current = null;
          miniMapMarkerRef.current = null;
        }
      };
    }
  }, []);

  // Actualizar posición del marcador y vista del mapa cuando cambien lat / lng
  useEffect(() => {
    if (!miniMapInstanceRef.current || !miniMapMarkerRef.current) return;
    miniMapMarkerRef.current.setLatLng([lat, lng]);
    miniMapMarkerRef.current.setIcon(
      createDraggableMiniPinIcon(
        fuenteUbicacion === 'ajuste_manual' ? 'EXACTA' : selectedCandidate?.precision || 'EXACTA'
      )
    );
    try {
      const center = miniMapInstanceRef.current.getCenter();
      const dist = Math.hypot(center.lat - lat, center.lng - lng);
      if (dist > 0.05) {
        miniMapInstanceRef.current.setView([lat, lng], 15);
      } else {
        miniMapInstanceRef.current.panTo([lat, lng], { animate: true, duration: 0.4 });
      }
    } catch {
      miniMapInstanceRef.current.setView([lat, lng], 15);
    }
  }, [lat, lng, selectedCandidate, fuenteUbicacion]);

  // Alternancia entre Calles y Satélite
  const toggleMapType = () => {
    const map = miniMapInstanceRef.current;
    if (!map || !streetsLayerRef.current || !satelliteLayerRef.current) return;

    if (mapType === 'streets') {
      map.removeLayer(streetsLayerRef.current);
      map.addLayer(satelliteLayerRef.current);
      setMapType('satellite');
    } else {
      map.removeLayer(satelliteLayerRef.current);
      map.addLayer(streetsLayerRef.current);
      setMapType('streets');
    }
  };

  // Filtrar municipios por departamento seleccionado
  const availableMunicipios = useMemo(() => {
    const region = normalizeMunicipalName(departamento);
    return COLOMBIA_MUNICIPIOS.filter((item) => normalizeMunicipalName(item.departamento || '') === region);
  }, [departamento]);

  // Dirección normalizada y DIAN en vivo
  const normalizedAddressPreview = useMemo(() => buildNormalizedAddress({
    departamento, municipio, barrio, tipoVia, numeroVia, letraVia, bis, cuadranteVia,
  }), [departamento, municipio, barrio, tipoVia, numeroVia, letraVia, bis, cuadranteVia]);

  const dianPreview = formatToDianAddress(
    `${normalizedAddressPreview}${barrio ? ` BR ${barrio}` : ''}${complemento ? ` ${complemento}` : ''}`
  );

  const structuredInput = useMemo<StructuredAddressInput>(() => ({
    departamento,
    municipio,
    tipoVia,
    numeroVia,
    letraVia,
    bis,
    cuadranteVia,
    barrio: barrio.trim(),
    complemento: complemento.trim(),
  }), [departamento, municipio, tipoVia, numeroVia, letraVia, bis, cuadranteVia, barrio, complemento]);
  const addressKey = JSON.stringify(structuredInput);
  const canSearchLocation = isDireccionValid || barrio.trim().length >= 3;
  const isUbicacionValida = fuenteUbicacion !== 'direccion' || (resolvedAddressKey === addressKey &&
    (isPinConfirmed || (selectedCandidate?.precision === 'EXACTA' && !cascadeResult?.hasTieConflict)));
  // Geocodificar en cascada con debounce al modificar la casilla de dirección
  useEffect(() => {
    setCascadeResult(null);
    setSelectedCandidate(null);
    setResolvedAddressKey(null);
    if (isGpsActive || fuenteUbicacion !== 'direccion' || !canSearchLocation) {
      setIsGeocoding(false);
      return;
    }

    let isCurrent = true;
    const revision = locationRevision.current;
    const controller = new AbortController();
    setIsPinConfirmed(false);
    setIsGeocoding(true);
    const timer = setTimeout(async () => {
      try {
        const result = await geocodeCascade(structuredInput, gpsData, { token: sessionToken, signal: controller.signal });
        if (!isCurrent || revision !== locationRevision.current) return;
        setCascadeResult(result);
        setSelectedCandidate(result.selected);
        setResolvedAddressKey(addressKey);
        const finalLat = Number(result.selected.lat.toFixed(6));
        const finalLng = Number(result.selected.lng.toFixed(6));
        setLat(finalLat);
        setLng(finalLng);
        if (miniMapMarkerRef.current) {
          miniMapMarkerRef.current.setLatLng([finalLat, finalLng]);
        }
        if (miniMapInstanceRef.current) {
          miniMapInstanceRef.current.setView([finalLat, finalLng], 17);
        }
      } catch {
        if (isCurrent && revision === locationRevision.current) {
          setErrorMsg('No encontramos la dirección. Marca el lugar en el mapa o usa tu ubicación.');
        }
      } finally {
        if (isCurrent && revision === locationRevision.current) setIsGeocoding(false);
      }
    }, 650);

    return () => {
      isCurrent = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [addressKey, fuenteUbicacion, gpsData, canSearchLocation, isGpsActive, sessionToken, structuredInput]);

  useEffect(() => {
    if (initialAddress) {
      const { tipo, num } = splitColombianAddressToInputs(initialAddress);
      setTipoVia(tipo);
      setNumeroVia(num);
    }
  }, [initialAddress]);

  useEffect(() => () => {
    locationRevision.current++;
  }, []);

  // Fijar la ubicación sin enviar las respuestas hasta que el usuario guarde.
  const handleGpsHighAccuracy = () => {
    if (isGpsActive || savingRef.current) return;
    setErrorMsg(null);

    const revision = ++locationRevision.current;
    setIsGpsActive(true);
    obtenerUbicacionExacta(
      async (gpsLat, gpsLng, gpsAccuracy) => {
        if (revision !== locationRevision.current) {
          setIsGpsActive(false);
          return;
        }
        // Coordenadas exactas fijadas sin importar restricciones manuales de dirección
        const finalLat = Number(gpsLat.toFixed(6));
        const finalLng = Number(gpsLng.toFixed(6));
        if (!isValidSurveyCoordinates(finalLat, finalLng)) {
          setIsGpsActive(false);
          setErrorMsg('Ubicación fuera de Colombia. VoxPin opera exclusivamente en territorio nacional.');
          return;
        }
        setGpsData({ lat: gpsLat, lng: gpsLng, accuracy: gpsAccuracy || 10 });
        setLat(finalLat);
        setLng(finalLng);
        setFuenteUbicacion('gps');
        setIsPinConfirmed(true);
        setIsGpsMarked(true);

        // Mover mini-mapa a nivel de predio (zoom 19) y reubicar marcador
        if (miniMapInstanceRef.current) {
          miniMapInstanceRef.current.flyTo([finalLat, finalLng], 19, { animate: true, duration: 0.8 });
        }
        if (miniMapMarkerRef.current) {
          miniMapMarkerRef.current.setLatLng([finalLat, finalLng]);
          miniMapMarkerRef.current.setIcon(createDraggableMiniPinIcon('EXACTA'));
        }

        // Geocodificación inversa satelital instantánea para obtener barrio, municipio y dirección referencial
        try {
          const rev = await fetchReverseGeocode(finalLat, finalLng);
          if (revision === locationRevision.current && rev) {
            if (rev.departamento) setDepartamento(rev.departamento);
            if (rev.municipio) setMunicipio(rev.municipio);
            if (rev.barrio) setBarrio(rev.barrio);
            if (rev.direccion) {
              const { tipo, num } = splitColombianAddressToInputs(rev.direccion);
              setTipoVia(tipo);
              setNumeroVia(num);
            }
          }
        } catch {
          // Las coordenadas se pueden guardar aunque el proveedor no devuelva una dirección.
        } finally {
          setIsGpsActive(false);
        }
      },
      (err) => {
        setIsGpsActive(false);
        if (revision === locationRevision.current) {
          setErrorMsg(`No pudimos usar tu ubicación. ${err.message} Escribe la dirección o marca el lugar en el mapa.`);
        }
      }
    );
  };

  // Confirmar Pin
  const handleConfirmLocation = () => {
    if (isGeocoding || isGpsActive) return;
    if (fuenteUbicacion === 'direccion' &&
        (resolvedAddressKey !== addressKey || selectedCandidate?.precision === 'SOLO_MUNICIPIO')) {
      setErrorMsg('Marca el lugar exacto en el mapa o usa tu ubicación.');
      return;
    }
    locationRevision.current++;
    if (miniMapMarkerRef.current) {
      const pos = miniMapMarkerRef.current.getLatLng();
      setLat(Number(pos.lat.toFixed(6)));
      setLng(Number(pos.lng.toFixed(6)));
    }
    if (fuenteUbicacion !== 'gps' && !selectedCandidate) {
      setFuenteUbicacion('ajuste_manual');
    }
    setIsPinConfirmed(true);
    setIsGpsMarked(true);
    setErrorMsg(null);
  };

  const nudgePin = (latDelta: number, lngDelta: number) => {
    locationRevision.current++;
    setLat((value) => Number((value + latDelta).toFixed(6)));
    setLng((value) => Number((value + lngDelta).toFixed(6)));
    setFuenteUbicacion('ajuste_manual');
    setIsPinConfirmed(false);
  };

  // Manejo de guardado final
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentStep !== totalSteps - 1 || savingRef.current || isGpsActive || isGeocoding) return;
    setErrorMsg(null);

    // REGLA ESTRICTA: Es obligatorio colocar primer nombre y primer apellido para poder guardar si o si
    if (!isNombreValid) {
      setCurrentStep(0);
      setErrorMsg('Escribe el primer nombre y el primer apellido.');
      const targetInput = !isPrimerNombreValid
        ? document.getElementById('input-primer-nombre')
        : document.getElementById('input-primer-apellido');
      if (targetInput) targetInput.focus();
      return;
    }

    // Validación Cédula de Ciudadanía si es obligatoria
    if (!isCedulaValid) {
      setCurrentStep(0);
      setErrorMsg('Escribe el número de cédula.');
      const cedulaInput = document.getElementById('input-cedula-ciudadania');
      if (cedulaInput) cedulaInput.focus();
      return;
    }

    // Validación Cláusula Habeas Data Ley 1581
    if (!habeasDataAceptado) {
      setErrorMsg('Marca la casilla de autorización para guardar.');
      const chk = document.getElementById('chk-habeas-data-captura');
      if (chk) chk.focus();
      return;
    }

    if (!isUbicacionValida) {
      setCurrentStep(1);
      setErrorMsg('Confirma la ubicación en el mapa.');
      return;
    }

    // Validar preguntas personalizadas obligatorias de la plantilla
    for (const field of customFields) {
      const isReq = Boolean(field.obligatorio ?? field.required);
      if (isReq) {
        const val = customAnswers[field.id];
        const isBlank =
          val === undefined ||
          val === null ||
          (Array.isArray(val) ? val.length === 0 : String(val).trim() === '');
        if (isBlank) {
          setCurrentStep(customFields.indexOf(field) + 2);
          setErrorMsg(`Responde la pregunta «${field.label}».`);
          return;
        }
      }
    }

    // Si no pulsó confirmar explícitamente, se confirma automáticamente al guardar
    setIsPinConfirmed(true);

    // Validar límites de Colombia
    if (!isValidSurveyCoordinates(lat, lng)) {
      setErrorMsg('Ubicación fuera de Colombia. VoxPin opera exclusivamente en territorio nacional.');
      return;
    }

    const precisionFinal: PrecisionLevel =
      fuenteUbicacion === 'gps'
        ? (gpsData?.accuracy ?? Infinity) <= 20 ? 'EXACTA' : 'APROXIMADA'
        : fuenteUbicacion === 'ajuste_manual' ? 'EXACTA' : selectedCandidate?.precision || 'APROXIMADA';

    const fullFormattedAddress =
      (numeroVia.trim() ? `${normalizedAddressPreview}${barrio ? `, Barrio ${barrio}` : ''}${complemento ? `, ${complemento}` : ''}` : '') ||
      (barrio ? `Barrio ${barrio}, ${municipio}` : `${municipio}, ${departamento}`) ||
      `Ubicación GPS Satelital (${lat.toFixed(6)}, ${lng.toFixed(6)})`;

    // Mapeo legible de preguntas y etiquetas
    const questionLabelsMap: Record<string, string> = {};
    (effectiveFields || []).forEach((f) => {
      questionLabelsMap[f.id] = f.label;
    });

    await saveSurvey({
      campaignId: selectedTemplate?.campanaId || 'camp-votality-2026',
      plantillaId: selectedTemplate?.id || null,
      name: fullPersonName,
      cedula: cedula.trim(),
      address: fullFormattedAddress,
      lat,
      lng,
      surveyorId,
      surveyorName,
      censusSector: barrio.trim() || municipio,
      fuente: fuenteUbicacion,
      nivelPrecision: precisionFinal,
      locationType: selectedCandidate?.locationType || (fuenteUbicacion === 'gps' ? 'ROOFTOP' : 'RANGE_INTERPOLATED'),
      candidatoElegido: selectedCandidate?.label || fullFormattedAddress,
      puntaje: selectedCandidate?.score || (fuenteUbicacion === 'gps' ? 100 : 90),
      advertencias: selectedCandidate?.warnings || [],
      direccionNormalizada: normalizedAddressPreview || fullFormattedAddress,
      barrio: barrio.trim(),
      departamento,
      municipio,
      habeasDataAceptado,
      questionLabels: questionLabelsMap,
      answers: {
        nombre: fullPersonName,
        cedula: cedula.trim(),
        primer_nombre: primerNombre.trim(),
        segundo_nombre: segundoNombre.trim(),
        primer_apellido: primerApellido.trim(),
        segundo_apellido: segundoApellido.trim(),
        alias: alias.trim(),
        direccion: fullFormattedAddress,
        direccion_normalizada: normalizedAddressPreview || fullFormattedAddress,
        direccion_dian: dianPreview || fullFormattedAddress,
        departamento,
        municipio,
        barrio: barrio.trim(),
        complemento: complemento.trim(),
        fuente_ubicacion: fuenteUbicacion,
        nivel_precision: precisionFinal,
        habeas_data_aceptado: habeasDataAceptado,
        ...customAnswers,
      },
    });
  };

  const precisionBadge = () => {
    if (fuenteUbicacion === 'gps' || fuenteUbicacion === 'ajuste_manual') {
      const label = fuenteUbicacion === 'gps'
        ? `GPS${gpsData?.accuracy ? ` · ±${Math.ceil(gpsData.accuracy)} m` : ''}`
        : 'Punto ajustado';
      return <span className="text-[11px] font-mono text-emerald-300">{label}</span>;
    }
    const prec = selectedCandidate?.precision || 'APROXIMADA';
    if (prec === 'EXACTA') {
      return (
        <span className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 bg-emerald-950/80 border border-emerald-500 text-emerald-300 rounded-sm font-bold">
          <CheckCircle className="w-3.5 h-3.5" /> Exacta
        </span>
      );
    }
    if (prec === 'APROXIMADA') {
      return (
        <span className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 bg-amber-950/80 border border-amber-500 text-amber-300 rounded-sm font-bold">
          <AlertCircle className="w-3.5 h-3.5" /> Aproximada
        </span>
      );
    }
    return (
      <span className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 bg-rose-950/80 border border-rose-500 text-rose-300 rounded-sm font-bold">
        <AlertTriangle className="w-3.5 h-3.5" /> Solo municipio
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/90 backdrop-blur-md font-sans select-none">
      <div role="dialog" aria-labelledby="capture-heading" className="flex max-h-[96dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-neutral-700 bg-black shadow-2xl">
        {/* Header con Selector Dinámico de Plantillas */}
        <div className="p-3.5 border-b border-[#262626] flex flex-wrap items-center justify-between gap-3 bg-[#050505]">
          <h2 id="capture-heading" className="text-lg font-bold text-white">Nueva encuesta</h2>

          <div className="flex items-center gap-3">
            {/* Selector desplegable de todas las plantillas de la campaña */}
            {templates && templates.length > 0 && (
              <div className="flex items-center gap-2 bg-[#111111] border border-[#333333] px-2.5 py-1 rounded-sm">
                <label htmlFor="select-plantilla-captura" className="text-xs text-neutral-300">
                  Formulario
                </label>
                <select
                  id="select-plantilla-captura"
                  value={selectedTemplateId}
                  onChange={(e) => {
                    setSelectedTemplateId(e.target.value);
                    setCustomAnswers({});
                  }}
                  className="bg-black text-white text-xs font-mono border-0 focus:outline-none cursor-pointer py-0.5"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.nombre} {tpl.activa ? '(activo)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid size-11 place-items-center rounded-md text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
              aria-label="Cerrar encuesta"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Form Body Split (Izquierda Formulario, Derecha Mini-Mapa de Confirmación) */}
        <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-y-auto md:overflow-hidden">
          <div className="md:flex md:min-h-0 md:flex-1">
          <div className={`w-full space-y-4 p-4 text-sm md:overflow-y-auto ${currentStep === 1 ? 'md:w-1/2 md:border-r md:border-neutral-800' : ''}`}>
            <div>
              <p className="mb-1 text-sm text-neutral-400">Paso {currentStep + 1} de {totalSteps}</p>
              <h3 ref={stepHeadingRef} tabIndex={-1} className="text-xl font-semibold text-white">
                {currentStep === 0 ? 'Datos de la persona' : currentStep === 1 ? 'Ubicación' : 'Preguntas'}
              </h3>
              <progress
                aria-label="Avance de la encuesta"
                value={currentStep + 1}
                max={totalSteps}
                className="mt-2 h-1.5 w-full accent-emerald-400"
              />
            </div>

            {currentStep === 0 && selectedTemplate?.responsabilidades && (
              <details className="rounded-md border border-neutral-800 px-3 py-2 text-sm text-neutral-300">
                <summary className="cursor-pointer font-medium">Responsabilidades del formulario</summary>
                <p className="mt-2">{selectedTemplate.responsabilidades}</p>
              </details>
            )}
            {currentStep === 0 && (
            <div
              className={`p-3.5 rounded-sm transition-all space-y-2.5 ${
                isNombreValid && isCedulaValid
                  ? 'border border-emerald-500/60 bg-emerald-950/10'
                  : 'border border-[#262626] bg-[#0a0a0a]'
              }`}
            >
              {/* Fila 1: Primer Nombre (Obligatorio) y Segundo Nombre (Opcional) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="input-primer-nombre" className="mb-1 block text-sm font-medium text-neutral-100">
                    Primer nombre <span className="text-red-300">*</span>
                  </label>
                  <input
                    id="input-primer-nombre"
                    type="text"
                    required
                    value={primerNombre}
                    onChange={(e) => setPrimerNombre(e.target.value)}
                    placeholder="Ej: Juan"
                    className={`w-full min-h-11 rounded-md border bg-neutral-900 px-2 text-base text-white outline-none transition-colors ${
                      isPrimerNombreValid
                        ? 'border-emerald-500/80 focus:border-emerald-400'
                        : 'border-neutral-700 focus:border-emerald-400'
                    }`}
                  />
                </div>
                <div>
                  <label htmlFor="input-segundo-nombre" className="mb-1 block text-sm font-medium text-neutral-100">
                    Segundo nombre <span className="text-xs text-neutral-400">(opcional)</span>
                  </label>
                  <input
                    id="input-segundo-nombre"
                    type="text"
                    value={segundoNombre}
                    onChange={(e) => setSegundoNombre(e.target.value)}
                    placeholder="Ej: David"
                    className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Fila 2: Primer Apellido (Obligatorio) y Segundo Apellido (Opcional) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="input-primer-apellido" className="mb-1 block text-sm font-medium text-neutral-100">
                    Primer apellido <span className="text-red-300">*</span>
                  </label>
                  <input
                    id="input-primer-apellido"
                    type="text"
                    required
                    value={primerApellido}
                    onChange={(e) => setPrimerApellido(e.target.value)}
                    placeholder="Ej: Pérez"
                    className={`w-full min-h-11 rounded-md border bg-neutral-900 px-2 text-base text-white outline-none transition-colors ${
                      isPrimerApellidoValid
                        ? 'border-emerald-500/80 focus:border-emerald-400'
                        : 'border-neutral-700 focus:border-emerald-400'
                    }`}
                  />
                </div>
                <div>
                  <label htmlFor="input-segundo-apellido" className="mb-1 block text-sm font-medium text-neutral-100">
                    Segundo apellido <span className="text-xs text-neutral-400">(opcional)</span>
                  </label>
                  <input
                    id="input-segundo-apellido"
                    type="text"
                    value={segundoApellido}
                    onChange={(e) => setSegundoApellido(e.target.value)}
                    placeholder="Ej: Gómez"
                    className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Fila 3: Cédula de Ciudadanía nativa con indicador de censura */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="input-cedula-ciudadania" className="mb-1 block text-sm font-medium text-neutral-100">
                    Número de cédula {isCedulaRequired && <span className="text-red-300">*</span>}
                  </label>
                  {cedulaField?.censurado && (
                    <span className="text-[9px] text-amber-300 flex items-center gap-1 font-mono font-normal bg-amber-950/60 border border-amber-500/40 px-1.5 py-0.2 rounded-xs">
                      <EyeOff className="w-2.5 h-2.5" /> Se muestra parcialmente
                    </span>
                  )}
                </div>
                <input
                  id="input-cedula-ciudadania"
                  type="text"
                  inputMode="numeric"
                  required={isCedulaRequired}
                  value={cedula}
                  onChange={(e) => setCedula(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="Ej: 1075234567"
                  className={`w-full min-h-11 rounded-md border bg-neutral-900 px-2 text-base text-white outline-none transition-colors ${
                    isCedulaValid
                      ? 'border-emerald-500/80 focus:border-emerald-400'
                      : 'border-neutral-700 focus:border-emerald-400'
                  }`}
                />
              </div>

              {/* Fila 4: Alias / Apodo (Opcional) */}
              <div>
                <label htmlFor="input-alias" className="mb-1 block text-sm font-medium text-neutral-100">
                    Apodo <span className="text-xs text-neutral-400">(opcional)</span>
                </label>
                <input
                  id="input-alias"
                  type="text"
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="Ej: El Capi, Doña Rosa, Chepe..."
                  className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none focus:border-emerald-400"
                />
              </div>

              {!isNombreValid && (
                <p className="text-[10px] font-mono text-red-400 mt-0.5">
                  * Es obligatorio colocar Primer Nombre y Primer Apellido para poder guardar si o si
                </p>
              )}
            </div>
            )}

            {/* PASO 2: Departamento, Municipio y Ubicación GPS */}
            {currentStep === 1 && (
            <div className="space-y-4">
            {/* Departamento y Municipio */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="input-departamento" className="mb-1 block text-sm font-medium text-neutral-100">
                  Departamento <span className="text-red-300">*</span>
                </label>
                <select
                  id="input-departamento"
                  value={departamento}
                  onChange={(e) => {
                    selectAddressLocation();
                    const newDept = e.target.value;
                    setDepartamento(newDept);
                    const cleanNew = normalizeMunicipalName(newDept);
                    const munis = COLOMBIA_MUNICIPIOS.filter((m) => {
                      return normalizeMunicipalName(m.departamento || '') === cleanNew;
                    });
                    const defaultMuni = munis[0]?.nombre || '';
                    setMunicipio(defaultMuni);
                    setBarrio('');
                    const foundMuni = munis.find((m) => m.nombre === defaultMuni) || munis[0];
                    if (foundMuni) {
                      setLat(foundMuni.lat);
                      setLng(foundMuni.lon);
                      setIsPinConfirmed(false);
                      if (miniMapMarkerRef.current) {
                        miniMapMarkerRef.current.setLatLng([foundMuni.lat, foundMuni.lon]);
                      }
                      if (miniMapInstanceRef.current) {
                        miniMapInstanceRef.current.setView([foundMuni.lat, foundMuni.lon], 15);
                      }
                    }
                  }}
                  className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none focus:border-emerald-400"
                >
                  {COLOMBIA_DEPARTAMENTOS.map((d) => (
                    <option key={d.dane_code} value={d.nombre}>
                      {d.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="input-municipio" className="mb-1 block text-sm font-medium text-neutral-100">
                  Municipio <span className="text-red-300">*</span>
                </label>
                <select
                  id="input-municipio"
                  value={municipio}
                  onChange={(e) => {
                    selectAddressLocation();
                    const newMuni = e.target.value;
                    setMunicipio(newMuni);
                    setBarrio('');
                    const foundMuni = availableMunicipios.find((item) => item.nombre === newMuni);
                    if (foundMuni) {
                      setLat(foundMuni.lat);
                      setLng(foundMuni.lon);
                      setIsPinConfirmed(false);
                      if (miniMapMarkerRef.current) {
                        miniMapMarkerRef.current.setLatLng([foundMuni.lat, foundMuni.lon]);
                      }
                      if (miniMapInstanceRef.current) {
                        miniMapInstanceRef.current.setView([foundMuni.lat, foundMuni.lon], 15);
                      }
                    }
                  }}
                  className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none focus:border-emerald-400"
                >
                  {availableMunicipios.length > 0 ? (
                    availableMunicipios.map((m) => (
                      <option key={m.dane_code || m.nombre} value={m.nombre || ''}>
                        {m.nombre || ''}
                      </option>
                    ))
                  ) : (
                    <option value={municipio}>{municipio}</option>
                  )}
                </select>
              </div>
            </div>

            {/* Barrio / Sector con buscador interactivo, auto-vuelo satelital y chips dinámicos */}
            <div className="space-y-2 p-3 bg-[#0d0d0d] border border-[#2a2a2a] hover:border-[#383838] transition-colors rounded-sm shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  <label htmlFor="input-barrio" className="mb-1 block text-sm font-medium text-neutral-100">
                  Barrio o sector
                  </label>
                </div>
                {isBarrioSearching ? (
                  <span className="flex items-center gap-1 text-[10px] font-mono text-amber-400 font-bold animate-pulse bg-amber-950/40 border border-amber-500/40 px-2 py-0.5 rounded-sm">
                    <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                    Cargando barrios…
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-[#a0a0a0]">Opcional</span>
                )}
              </div>

              {/* Casilla de búsqueda con icono y botón de limpiar */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#666666] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="input-barrio"
                  list="barrios-sugeridos-list"
                  value={barrio}
                  onChange={(e) => handleSelectBarrio(e.target.value)}
                  placeholder={`Escribe el nombre del barrio`}
                  className="w-full bg-[#141414] text-[#FFFFFF] pl-8 pr-8 py-2 border border-[#333333] focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 rounded-sm text-xs font-mono focus:outline-none transition-all placeholder:text-[#555555]"
                />
                {barrio && (
                  <button
                    type="button"
                    onClick={() => handleSelectBarrio('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#777777] hover:text-white p-0.5 transition-colors cursor-pointer"
                    title="Borrar barrio"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <datalist id="barrios-sugeridos-list">
                  {filteredBarrios.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
              {filteredBarrios.length === 0 && !isBarrioSearching && (
                <p className="text-[10px] text-[#a0a0a0]">Puedes escribir un barrio que no aparezca en el catálogo.</p>
              )}
              <p className="text-[10px] text-[#a0a0a0]">
                <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
                {normalizeMunicipalName(municipio) === 'bogota' && (
                  <> · <a className="underline" href="https://datosabiertos.bogota.gov.co/dataset/sector-catastral" target="_blank" rel="noreferrer">Sectores de Catastro Bogotá</a></>
                )}
              </p>

              {/* Chips dinámicos de barrios filtrados con diseño pulido */}
              {availableBarrios.length > 0 && (
                <details className="space-y-2 pt-1">
                  <summary className="min-h-10 w-fit cursor-pointer py-2 text-sm font-medium text-neutral-200">Ver barrios de {municipio}</summary>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                    {filteredBarrios.slice(0, 60).map((b) => {
                      const isSelected = barrio.toLowerCase() === b.toLowerCase();
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => handleSelectBarrio(b)}
                          className={`px-2 py-1 rounded text-[10px] font-mono border transition-all cursor-pointer ${isSelected
                              ? 'bg-emerald-500 text-black font-bold border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.35)]'
                              : 'bg-[#141414] text-[#aaaaaa] border-[#2e2e2e] hover:text-white hover:border-[#555555] hover:bg-[#1c1c1c]'
                            }`}
                        >
                          {b}
                        </button>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>

            <div className="space-y-2">
                <label htmlFor="capture-address" className="block text-sm font-semibold text-white">Dirección</label>
                <div className="flex items-center gap-2">
                  {/* Selector con siglas DIAN (Calle CL, Carrera KR, etc.) */}
                  <select
                    aria-label="Tipo de vía"
                    value={tipoVia}
                    onChange={(e) => {
                      selectAddressLocation();
                      setTipoVia(e.target.value);
                    }}
                    className="min-h-11 w-[45%] max-w-36 rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    <option value="Calle">Calle</option>
                    <option value="Carrera">Carrera</option>
                    <option value="Diagonal">Diagonal</option>
                    <option value="Transversal">Transversal</option>
                    <option value="Avenida">Avenida</option>
                    <option value="Avenida Calle">Av. Calle</option>
                    <option value="Avenida Carrera">Av. Carrera</option>
                    <option value="Circular">Circular</option>
                  </select>

                  {/* La Casilla Verde donde escribe "23 # 6-13", "23 6-13", "73 Sur # 80-15" */}
                  <input
                    type="text"
                    id="capture-address"
                    required={fuenteUbicacion === 'direccion' && !barrio.trim()}
                    placeholder="Ej: Calle 73 Sur # 80-15"
                    value={numeroVia}
                    onChange={(e) => {
                      selectAddressLocation();
                      setNumeroVia(e.target.value);
                    }}
                    className="min-h-11 min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-900 px-2 text-base text-white outline-none placeholder:text-neutral-400 focus:border-emerald-400"
                  />
                </div>
            </div>

            {/* Botón GPS de Alta Precisión */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGpsHighAccuracy}
                disabled={isGpsActive || isSaving}
                className="flex-1 min-h-11 px-3 bg-neutral-900 hover:bg-white text-white hover:text-black border border-neutral-700 rounded-md text-sm font-semibold focus-visible:outline-2 focus-visible:outline-emerald-400 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {isGpsActive ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Crosshair className="w-3.5 h-3.5" />
                )}
                <span>{isGpsActive ? "Buscando tu ubicación…" : "Usar mi ubicación"}</span>
              </button>
            </div>
            </div>
            )}

            {/* PASOS 3..N: SECCIÓN DINÁMICA DE PREGUNTAS PERSONALIZADAS (Una por slide del carrusel) */}
            {customFields.length > 0 && currentStep >= 2 && (
              <div id="seccion-preguntas-personalizadas" className="pt-1 space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-[#1c1c1c]">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#00FF85] font-bold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Pregunta {currentStep - 1} de {customFields.length}</span>
                  </div>
                </div>

                {customFields.map((field, idx) => {
                  if (currentStep !== 2 + idx) return null;
                  const val = customAnswers[field.id];
                  const isMandatory = Boolean(field.obligatorio ?? field.required);
                  const isFieldCensored = Boolean(field.censurado ?? field.censurar);
                  const fieldOptions = field.opciones || field.options || ['Opción A', 'Opción B'];
                  const fType = field.tipo || field.type || 'text';

                  return (
                    <div
                      key={field.id}
                      className="p-3.5 bg-[#0a0a0a] rounded-sm border border-[#262626] focus-within:border-[#FFFFFF] transition-all space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span id={`capture-question-${field.id}`} className="text-base font-semibold text-white flex items-center gap-1.5">
                          <span>{field.label}</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {isFieldCensored && (
                            <span className="text-[9px] font-mono text-amber-300 bg-amber-950/70 px-1.5 py-0.5 rounded border border-amber-600/40 font-bold flex items-center gap-1">
                              <EyeOff className="w-2.5 h-2.5" /> Censurado
                            </span>
                          )}
                          {isMandatory ? (
                            <span className="text-[9px] font-mono uppercase text-red-400 bg-red-950/50 px-2 py-0.5 rounded border border-red-800/50 font-bold">
                              Obligatoria
                            </span>
                          ) : (
                            <span className="text-[9px] font-mono text-[#888888] bg-[#141414] px-1.5 py-0.5 rounded border border-[#2a2a2a]">
                              Opcional
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Campo de Texto Abierto */}
                      {fType === 'text' && (
                        <input
                          type="text"
                          value={val || ''}
                          onChange={(e) =>
                            setCustomAnswers((prev) => ({
                              ...prev,
                              [field.id]: e.target.value,
                            }))
                          }
                          aria-labelledby={`capture-question-${field.id}`}
                          placeholder="Escribe la respuesta"
                          className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-base text-white outline-none placeholder:text-neutral-400 focus:border-emerald-400"
                        />
                      )}

                      {/* Campo Numérico */}
                      {fType === 'number' && (
                        <input
                          type="number"
                          value={val !== undefined ? val : ''}
                          onChange={(e) =>
                            setCustomAnswers((prev) => ({
                              ...prev,
                              [field.id]: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          aria-labelledby={`capture-question-${field.id}`}
                          placeholder="Escribe un número"
                          className="w-full min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-base text-white outline-none placeholder:text-neutral-400 focus:border-emerald-400 font-mono"
                        />
                      )}

                      {/* Campo Fecha */}
                      {fType === 'date' && (
                        <input
                          type="date"
                          aria-labelledby={`capture-question-${field.id}`}
                          value={val || ''}
                          onChange={(e) =>
                            setCustomAnswers((prev) => ({
                              ...prev,
                              [field.id]: e.target.value,
                            }))
                          }
                          className="w-full bg-[#111111] border border-[#333333] focus:border-[#FFFFFF] px-3 py-2 text-xs text-white rounded-sm outline-none transition-colors font-mono cursor-pointer"
                        />
                      )}

                      {/* Campo Lista Desplegable (Select) */}
                      {fType === 'select' && (
                        <div className="space-y-1.5">
                          <select
                            value={val !== undefined ? String(val) : ''}
                            onChange={(e) =>
                              setCustomAnswers((prev) => ({
                                ...prev,
                                [field.id]: e.target.value,
                              }))
                            }
                            className="w-full bg-[#111111] border border-[#333333] text-white px-3 py-2 text-xs font-mono rounded-sm focus:border-[#FFFFFF] outline-none cursor-pointer"
                          >
                            <option value="" className="bg-[#111111] text-[#888888]">
                              -- Seleccione una opción --
                            </option>
                            {fieldOptions.map((opt) => (
                              <option key={opt} value={opt} className="bg-[#111111] text-white">
                                {opt}
                              </option>
                            ))}
                          </select>

                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {fieldOptions.map((opt) => {
                              const isSelected = val === opt;
                              return (
                                <button
                                  type="button"
                                  key={opt}
                                  onClick={() =>
                                    setCustomAnswers((prev) => ({
                                      ...prev,
                                      [field.id]: opt,
                                    }))
                                  }
                                  className={`px-2.5 py-1 text-xs font-mono rounded-xs border transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#00FF85] text-black border-[#00FF85] font-bold shadow-[0_0_8px_rgba(0,255,133,0.3)]'
                                      : 'bg-[#141414] text-[#aaaaaa] border-[#333333] hover:text-white hover:border-[#666666]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Campo Selección Única (Radio) */}
                      {fType === 'radio' && (
                        <div className="space-y-1.5 pt-1">
                          {fieldOptions.map((opt) => {
                            const isChecked = val === opt;
                            return (
                              <label
                                key={opt}
                                onClick={() =>
                                  setCustomAnswers((prev) => ({
                                    ...prev,
                                    [field.id]: opt,
                                  }))
                                }
                                className={`flex items-center gap-2.5 p-2 rounded-xs border cursor-pointer transition-all ${
                                  isChecked
                                    ? 'bg-white text-black border-white font-bold shadow-sm'
                                    : 'bg-[#141414] text-[#cccccc] border-[#333333] hover:border-[#666666]'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`radio_${field.id}`}
                                  value={opt}
                                  checked={isChecked}
                                  onChange={() =>
                                    setCustomAnswers((prev) => ({
                                      ...prev,
                                      [field.id]: opt,
                                    }))
                                  }
                                  className="accent-black w-3.5 h-3.5 cursor-pointer"
                                />
                                <span className="text-xs font-mono">{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {/* Campo Opción Múltiple (Checkbox / Casillas que guardan arreglo) */}
                      {fType === 'checkbox' && (
                        <div className="space-y-1.5 pt-1">
                          {fieldOptions.map((opt) => {
                            const currentList: string[] = Array.isArray(val)
                              ? val
                              : typeof val === 'string' && val.length > 0
                              ? val.split(', ')
                              : [];
                            const isChecked = currentList.includes(opt);
                            return (
                              <label
                                key={opt}
                                className={`flex items-center gap-2.5 p-2 rounded-xs border cursor-pointer transition-all ${
                                  isChecked
                                    ? 'bg-[#003820] text-[#00FF85] border-[#00FF85]/60 font-bold shadow-sm'
                                    : 'bg-[#141414] text-[#cccccc] border-[#333333] hover:border-[#666666]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  value={opt}
                                  checked={isChecked}
                                  onChange={(e) => {
                                    let nextList: string[];
                                    if (e.target.checked) {
                                      nextList = [...currentList, opt];
                                    } else {
                                      nextList = currentList.filter((x) => x !== opt);
                                    }
                                    setCustomAnswers((prev) => ({
                                      ...prev,
                                      [field.id]: nextList,
                                    }));
                                  }}
                                  className="accent-[#00FF85] w-3.5 h-3.5 cursor-pointer"
                                />
                                <span className="text-xs font-mono">{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {/* Campo Booleano (Sí / No) */}
                      {fType === 'boolean' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCustomAnswers((prev) => ({
                                ...prev,
                                [field.id]: true,
                              }))
                            }
                            className={`flex-1 py-1.5 text-xs font-mono font-bold uppercase rounded-xs border transition-all cursor-pointer ${
                              val === true
                                ? 'bg-emerald-500 text-black border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                                : 'bg-[#141414] text-[#888888] border-[#333333] hover:text-white'
                            }`}
                          >
                            ✓ Sí
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setCustomAnswers((prev) => ({
                                ...prev,
                                [field.id]: false,
                              }))
                            }
                            className={`flex-1 py-1.5 text-xs font-mono font-bold uppercase rounded-xs border transition-all cursor-pointer ${
                              val === false
                                ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.3)]'
                                : 'bg-[#141414] text-[#888888] border-[#333333] hover:text-white'
                            }`}
                          >
                            ✕ No
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

          </div>

          {/* Panel Derecho: Mini-Mapa de Confirmación Obligatoria (Solo visible en Paso 2: Ubicación y Dirección) */}
          <div className={currentStep === 1 ? 'w-full md:w-1/2 p-4 flex flex-col justify-between space-y-3 bg-[#050505] md:overflow-y-auto min-h-0' : 'hidden'}>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FFFFFF]" />
                  <span className="font-mono text-xs uppercase font-bold text-white">
                    Revisa el punto en el mapa
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {precisionBadge()}
                </div>
              </div>

              {/* Información entendida por el geocodificador */}
              <div className="p-2.5 bg-[#0e0e0e] border border-[#262626] rounded-sm text-xs font-mono space-y-1">
                <div className="text-[#888888] text-[10px]">Dirección encontrada</div>
                <div className="break-words text-sm font-medium text-white" aria-live="polite">
                  {fuenteUbicacion === 'direccion'
                    ? selectedCandidate?.label || (isGeocoding ? 'Buscando dirección…' : 'Sin dirección confirmada')
                    : normalizedAddressPreview || (fuenteUbicacion === 'gps' ? 'Tu ubicación' : 'Ubicación ajustada en el mapa')}
                </div>

              </div>

              {/* Advertencias de consistencia */}
              {cascadeResult?.hasTieConflict && cascadeResult.tieCandidates && (
                <div className="space-y-1 text-xs">
                  <p>{cascadeResult.explanation}</p>
                  {cascadeResult.tieCandidates.map((candidate, index) => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => {
                        setSelectedCandidate(candidate);
                        setLat(candidate.lat);
                        setLng(candidate.lng);
                        setIsPinConfirmed(false);
                      }}
                      aria-pressed={selectedCandidate?.id === candidate.id}
                      className="block w-full rounded-sm border border-white/30 px-2 py-1 text-left aria-pressed:border-emerald-400"
                    >
                      {index + 1}. {candidate.label} ({candidate.lat.toFixed(5)}, {candidate.lng.toFixed(5)})
                    </button>
                  ))}
                </div>
              )}
              {selectedCandidate?.warnings && selectedCandidate.warnings.length > 0 && (
                <div className="p-2.5 bg-amber-950/40 border border-amber-600/50 rounded-sm text-amber-200 text-xs font-mono flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    {selectedCandidate.warnings.map((w, idx) => (
                      <div key={idx}>{w}</div>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-sm text-neutral-300">Toca el lugar en el mapa o arrastra el punto.</p>
              <div className="relative w-full h-64 sm:h-72 bg-[#141414] border border-[#FFFFFF] rounded-sm overflow-hidden shadow-inner">
                {/* Contenedor DOM para la instancia real de Leaflet */}
                <div ref={miniMapContainerRef} className="w-full h-full z-0" />

                {/* Botón flotante para alternar Calles vs Satélite */}
                <div className="absolute top-2 right-2 z-10">
                  <button
                    type="button"
                    onClick={toggleMapType}
                    className="flex items-center gap-1.5 px-2.5 py-1 bg-black/90 hover:bg-white text-white hover:text-black border border-white/60 rounded-xs font-mono text-[10px] uppercase font-bold transition-all shadow-lg backdrop-blur-md cursor-pointer"
                    title="Alternar entre vista de calles y vista satélite fotográfica"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>{mapType === 'streets' ? 'Satélite' : 'Calles'}</span>
                  </button>
                </div>

                {/* Controles de Micro-Ajuste Manual en cruz */}
                <div className="absolute bottom-2 right-12 flex gap-1 z-10">
                  <button
                    type="button"
                    onClick={() => nudgePin(0.00005, 0)}
                    className="p-1 px-1.5 bg-black/90 hover:bg-white text-white hover:text-black border border-white/60 text-[9px] font-mono rounded-xs shadow-md transition-colors"
                    title="Mover Norte (Micro-ajuste)"
                  >
                    ▲ N
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePin(-0.00005, 0)}
                    className="p-1 px-1.5 bg-black/90 hover:bg-white text-white hover:text-black border border-white/60 text-[9px] font-mono rounded-xs shadow-md transition-colors"
                    title="Mover Sur (Micro-ajuste)"
                  >
                    ▼ S
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePin(0, -0.00005)}
                    className="p-1 px-1.5 bg-black/90 hover:bg-white text-white hover:text-black border border-white/60 text-[9px] font-mono rounded-xs shadow-md transition-colors"
                    title="Mover Oeste (Micro-ajuste)"
                  >
                    ◀ O
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePin(0, 0.00005)}
                    className="p-1 px-1.5 bg-black/90 hover:bg-white text-white hover:text-black border border-white/60 text-[9px] font-mono rounded-xs shadow-md transition-colors"
                    title="Mover Este (Micro-ajuste)"
                  >
                    ▶ E
                  </button>
                </div>
              </div>

              {/* Botón de Confirmación Obligatoria del Pin */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleConfirmLocation}
                  disabled={isGeocoding || isGpsActive}
                  className={`w-full min-h-11 px-3 text-sm font-bold rounded-md flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 gap-2 transition-all cursor-pointer shadow-md ${isPinConfirmed
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400'
                      : 'bg-white hover:bg-[#e5e5e5] text-black border border-black'
                    }`}
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>
                    {isPinConfirmed
                      ? 'Ubicación confirmada'
                      : 'Confirmar ubicación'}
                  </span>
                </button>
              </div>

            </div>
          </div>
          </div>

          <div className="space-y-3 border-t border-neutral-800 bg-neutral-950 p-4">
            {currentStep === totalSteps - 1 && (
              <div className="space-y-2 text-sm">
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-white">
                  <input
                    id="chk-habeas-data-captura"
                    type="checkbox"
                    checked={habeasDataAceptado}
                    onChange={(event) => setHabeasDataAceptado(event.target.checked)}
                    className="size-5 shrink-0 accent-emerald-400"
                  />
                  La persona autoriza el uso de sus datos
                </label>
                <details>
                  <summary className="w-fit cursor-pointer rounded-sm text-neutral-300 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-emerald-400">Leer la autorización</summary>
                  <p className="mt-2 max-h-32 overflow-y-auto text-neutral-300">{habeasDataTexto}</p>
                </details>
              </div>
            )}
            {errorMsg && (
              <p role="alert" className="rounded-md border border-red-500/70 bg-red-950/70 p-2 text-sm text-red-100">
                {errorMsg}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  if (currentStep === 0) {
                    onClose();
                  } else {
                    setErrorMsg(null);
                    setCurrentStep(currentStep - 1);
                  }
                }}
                disabled={isSaving}
                className="min-h-11 rounded-md px-3 text-sm font-medium text-neutral-200 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {currentStep === 0 ? 'Cancelar' : 'Atrás'}
              </button>
              {currentStep === totalSteps - 1 ? (
                <button
                  key="save"
                  type="submit"
                  disabled={isSaving || isGpsActive || isGeocoding}
                  className="min-h-11 rounded-md bg-emerald-400 px-4 text-sm font-bold text-black hover:bg-emerald-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:opacity-50"
                >
                  {isSaving ? 'Guardando…' : 'Guardar encuesta'}
                </button>
              ) : (
                <button
                  key="next"
                  type="button"
                  onClick={() => {
                    if (currentStep === 0 && (!isNombreValid || !isCedulaValid)) {
                      setErrorMsg(!isNombreValid ? 'Escribe el primer nombre y el primer apellido.' : 'Escribe el número de cédula.');
                      return;
                    }
                    if (currentStep === 1 && !isUbicacionValida) {
                      setErrorMsg(isGeocoding ? 'Estamos buscando la dirección. Espera un momento.' : 'Confirma la ubicación en el mapa.');
                      return;
                    }
                    setErrorMsg(null);
                    setCurrentStep(currentStep + 1);
                  }}
                  className="min-h-11 rounded-md bg-white px-4 text-sm font-bold text-black hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                >
                  Siguiente
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
