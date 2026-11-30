import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  Check,
  Lock,
  AlertCircle,
  Save,
  ShieldCheck,
  EyeOff,
  Eye,
  FileText,
  Scale,
  CheckSquare,
  Layers,
  Loader2,
  Info,
  Edit3,
  BarChart3,
} from 'lucide-react';
import { FormField, SurveyTemplate, UserRole } from '../../types/votality';
import { DEFAULT_HABEAS_DATA_TEXT, INITIAL_FORM_FIELDS } from '../../data/votalityMock';
import { maskSensitiveValue } from '../../utils/sensitiveMask';

interface VotalityFormEditorModalProps {
  templates: SurveyTemplate[];
  activeTemplate: SurveyTemplate | null;
  campanaId: string;
  onSaveTemplate: (template: SurveyTemplate, isNew: boolean) => Promise<SurveyTemplate | void>;
  onDeleteTemplate?: (templateId: string) => Promise<void>;
  onSelectActiveTemplate?: (template: SurveyTemplate) => Promise<void>;
  onClose: () => void;
  userRole: UserRole;
  surveys?: any[];
}

const NATIVE_FIELD_IDS = ['nombre', 'cedula', 'direccion'];

function normalizeClientField(field: Partial<FormField>): FormField {
  const id = String(field.id || '').trim();
  const tipo = (field.tipo || field.type || 'text') as FormField['type'];
  const obligatorio = Boolean(
    field.obligatorio !== undefined ? field.obligatorio : field.required
  );
  const censurado = Boolean(
    field.censurado !== undefined
      ? field.censurado
      : field.censurar !== undefined
        ? field.censurar
        : id === 'cedula'
  );
  const nativo =
    NATIVE_FIELD_IDS.includes(id) ||
    Boolean(field.nativo !== undefined ? field.nativo : field.isDefault);
  const opciones = field.opciones || field.options;

  return {
    id,
    label: String(field.label || id).trim(),
    type: tipo,
    tipo,
    required: obligatorio,
    obligatorio,
    isDefault: nativo,
    nativo,
    censurar: censurado,
    censurado,
    ...(opciones && opciones.length > 0 ? { options: opciones, opciones } : {}),
  };
}

function ensureNativeFields(campos: FormField[]): FormField[] {
  const normalizedList = (campos || []).map((c) => normalizeClientField(c));
  const existingMap = new Map(normalizedList.map((c) => [c.id, c]));
  const result: FormField[] = [];

  for (const base of INITIAL_FORM_FIELDS) {
    const found = existingMap.get(base.id);
    if (found) {
      result.push(
        normalizeClientField({
          ...base,
          ...found,
          isDefault: true,
          nativo: true,
        })
      );
      existingMap.delete(base.id);
    } else {
      result.push(normalizeClientField({ ...base, isDefault: true, nativo: true }));
    }
  }

  for (const custom of existingMap.values()) {
    result.push(normalizeClientField(custom));
  }

  return result;
}

export const VotalityFormEditorModal: React.FC<VotalityFormEditorModalProps> = ({
  templates,
  activeTemplate,
  campanaId,
  onSaveTemplate,
  onDeleteTemplate,
  onSelectActiveTemplate,
  onClose,
  surveys = [],
}) => {
  const createFreshNativeFields = (): FormField[] => [
    normalizeClientField({
      id: 'nombre',
      label: 'Nombres y Apellidos',
      type: 'text',
      tipo: 'text',
      required: true,
      obligatorio: true,
      isDefault: true,
      nativo: true,
      censurar: false,
      censurado: false,
    }),
    normalizeClientField({
      id: 'cedula',
      label: 'Cédula de Ciudadanía',
      type: 'text',
      tipo: 'text',
      required: true,
      obligatorio: true,
      isDefault: true,
      nativo: true,
      censurar: true,
      censurado: true,
    }),
    normalizeClientField({
      id: 'direccion',
      label: 'Dirección',
      type: 'text',
      tipo: 'text',
      required: true,
      obligatorio: true,
      isDefault: true,
      nativo: true,
      censurar: false,
      censurado: false,
    }),
  ];

  const buildDraftFromTemplate = (tpl?: SurveyTemplate | null): SurveyTemplate => {
    if (tpl) {
      const clausulaLegal =
        tpl.clausula_habeas_data || tpl.habeasData?.textoLegal || DEFAULT_HABEAS_DATA_TEXT;
      return {
        ...tpl,
        campos: ensureNativeFields(JSON.parse(JSON.stringify(tpl.campos || INITIAL_FORM_FIELDS))),
        clausula_habeas_data: clausulaLegal,
        habeasData: {
          activo: true,
          titulo:
            tpl.habeasData?.titulo ||
            'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
          textoLegal: clausulaLegal,
          requeridoEnMovil: true,
        },
      };
    }
    return {
      id: '',
      campanaId,
      nombre: '',
      responsabilidades: '',
      campos: createFreshNativeFields(),
      clausula_habeas_data: DEFAULT_HABEAS_DATA_TEXT,
      habeasData: {
        activo: true,
        titulo: 'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
        textoLegal: DEFAULT_HABEAS_DATA_TEXT,
        requeridoEnMovil: true,
      },
      activa: true,
      updatedAt: new Date().toISOString(),
    };
  };

  // plantillaActivaId === null indica modo CREACIÓN (POST nuevo registro sin sobrescribir previas)
  const [plantillaActivaId, setPlantillaActivaId] = useState<string | null>(
    activeTemplate?.id ?? null
  );
  const isCreatingNew = plantillaActivaId === null;
  const [draft, setDraft] = useState<SurveyTemplate>(() => buildDraftFromTemplate(activeTemplate));
  const [recentlyAddedIds, setRecentlyAddedIds] = useState<string[]>([]);
  const [showHabeasInfoModal, setShowHabeasInfoModal] = useState(false);
  const [activeTab, setActiveTab] = useState<'plantillas' | 'preguntas' | 'activas'>('plantillas');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);

  // Estados para añadir campo personalizado
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<FormField['type']>('text');
  const [newOptionsText, setNewOptionsText] = useState('');
  const [newRequired, setNewRequired] = useState(false);
  const [newCensurar, setNewCensurar] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Sincronizar borrador si la plantilla seleccionada fue actualizada o eliminada en la nube
  useEffect(() => {
    if (plantillaActivaId === null) return;
    const stillExists = templates.find((t) => t.id === plantillaActivaId);
    if (stillExists) {
      if (stillExists.activa !== draft.activa) {
        setDraft((prev) => ({ ...prev, activa: stillExists.activa }));
      }
      return;
    }
    if (activeTemplate) {
      setPlantillaActivaId(activeTemplate.id);
      setDraft(buildDraftFromTemplate(activeTemplate));
    } else if (templates.length > 0) {
      setPlantillaActivaId(templates[0].id);
      setDraft(buildDraftFromTemplate(templates[0]));
    }
  }, [activeTemplate?.id, templates, plantillaActivaId]);

  const resetCustomFieldInputs = () => {
    setNewLabel('');
    setNewType('text');
    setNewOptionsText('');
    setNewRequired(false);
    setNewCensurar(false);
  };

  const handleSelectExisting = (tpl: SurveyTemplate) => {
    setValidationError(null);
    setHasSaved(false);
    setRecentlyAddedIds([]);
    resetCustomFieldInputs();
    setPlantillaActivaId(tpl.id);
    setDraft(buildDraftFromTemplate(tpl));
  };

  const handleStartNewTemplate = () => {
    setValidationError(null);
    setHasSaved(false);
    setRecentlyAddedIds([]);
    resetCustomFieldInputs();
    setPlantillaActivaId(null);
    setDraft(buildDraftFromTemplate(null));
  };

  const handleToggleCensurar = (fieldId: string) => {
    setDraft((prev) => ({
      ...prev,
      campos: prev.campos.map((f) => {
        if (f.id !== fieldId) return f;
        const nextCensored = !(f.censurado ?? f.censurar);
        return { ...f, censurar: nextCensored, censurado: nextCensored };
      }),
    }));
  };

  const handleToggleRequired = (fieldId: string) => {
    setDraft((prev) => ({
      ...prev,
      campos: prev.campos.map((f) => {
        if (f.id !== fieldId) return f;
        const nextReq = !(f.obligatorio ?? f.required);
        return { ...f, required: nextReq, obligatorio: nextReq };
      }),
    }));
  };

  const handleAddField = () => {
    setValidationError(null);
    const trimmedLabel = newLabel.trim();
    if (!trimmedLabel) {
      setValidationError('Ingresa el nombre o enunciado de la pregunta.');
      return;
    }

    const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const hasOptions = newType === 'select' || newType === 'radio' || newType === 'checkbox';
    let options: string[] | undefined = undefined;

    if (hasOptions) {
      options = newOptionsText
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      if (!options || options.length === 0) {
        options = ['Sí', 'No', 'No sabe'];
      }
    }

    const newField: FormField = normalizeClientField({
      id,
      label: trimmedLabel,
      type: newType,
      tipo: newType,
      options,
      opciones: options,
      required: newRequired,
      obligatorio: newRequired,
      isDefault: false,
      nativo: false,
      censurar: newCensurar,
      censurado: newCensurar,
    });

    setDraft((prev) => ({
      ...prev,
      campos: [...prev.campos, newField],
    }));
    setRecentlyAddedIds((prev) => [...prev, id]);

    setNewLabel('');
    setNewOptionsText('');
    setNewRequired(false);
    setNewCensurar(false);
  };

  const handleDeleteField = (id: string) => {
    if (NATIVE_FIELD_IDS.includes(id)) return;
    setDraft((prev) => ({
      ...prev,
      campos: prev.campos.filter((f) => f.id !== id),
    }));
    setRecentlyAddedIds((prev) => prev.filter((item) => item !== id));
  };

  const handleSave = async () => {
    setValidationError(null);

    if (!draft.nombre.trim()) {
      setValidationError('Debes asignar un nombre a la plantilla de encuesta.');
      return;
    }
    if (!draft.responsabilidades.trim()) {
      setValidationError(
        'Debes especificar las responsabilidades y alcance de la plantilla (quién recolecta, finalidad del dato y nivel de acceso).'
      );
      return;
    }
    const clausulaFinal = (draft.clausula_habeas_data || draft.habeasData.textoLegal || '').trim();
    if (!clausulaFinal) {
      setValidationError(
        'La cláusula legal de Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012) es obligatoria.'
      );
      return;
    }

    let workingCampos = [...draft.campos];

    // Si el usuario escribió un apartado pero no hizo clic en "+ Añadir Campo" antes de Guardar
    if (newLabel.trim()) {
      const trimmedLabel = newLabel.trim();
      const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const hasOptions = newType === 'select' || newType === 'radio' || newType === 'checkbox';
      let options: string[] | undefined = undefined;

      if (hasOptions) {
        options = newOptionsText
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean);
        if (!options || options.length === 0) {
          options = ['Sí', 'No', 'No sabe'];
        }
      }

      const autoField: FormField = normalizeClientField({
        id,
        label: trimmedLabel,
        type: newType,
        tipo: newType,
        options,
        opciones: options,
        required: newRequired,
        obligatorio: newRequired,
        isDefault: false,
        nativo: false,
        censurar: newCensurar,
        censurado: newCensurar,
      });

      workingCampos.push(autoField);
      resetCustomFieldInputs();
    }

    const camposFinales = ensureNativeFields(workingCampos);

    setIsSaving(true);
    try {
      const isNew = plantillaActivaId === null || !plantillaActivaId;
      const payload: SurveyTemplate = {
        ...draft,
        id: isNew ? '' : plantillaActivaId,
        campanaId,
        campana_id: campanaId,
        nombre: draft.nombre.trim(),
        responsabilidades: draft.responsabilidades.trim(),
        campos: camposFinales,
        clausula_habeas_data: clausulaFinal,
        habeasData: {
          activo: true,
          titulo:
            draft.habeasData.titulo.trim() ||
            'Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)',
          textoLegal: clausulaFinal,
          requeridoEnMovil: true,
        },
        activa: true,
        updatedAt: new Date().toISOString(),
      };

      const saved = await onSaveTemplate(payload, isNew);
      const finalTemplate = (saved as SurveyTemplate) || payload;
      setPlantillaActivaId(finalTemplate.id || plantillaActivaId);
      setDraft(buildDraftFromTemplate(finalTemplate));
      setRecentlyAddedIds([]);
      setHasSaved(true);
      setTimeout(() => {
        setHasSaved(false);
      }, 2500);
    } catch (err: any) {
      setValidationError(err?.message || 'Error guardando la plantilla en la nube.');
    } finally {
      setIsSaving(false);
    }
  };

  const censoredCount = draft.campos.filter((f) => Boolean(f.censurado ?? f.censurar)).length;

  return (
    <div
      id="modal-editar-formulario"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/90 backdrop-blur-md select-none font-sans"
    >
      <div className="bg-[#000000] border-2 border-[#FFFFFF] w-full max-w-4xl rounded-sm shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 border-b border-[#262626] bg-[#090909] flex items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#00FF85] font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>GESTOR DE PLANTILLAS EN LA NUBE // LEY 1581 DE 2012</span>
            </div>
            <h2 className="text-base font-bold text-[#FFFFFF] mt-0.5">
              Plantillas de Encuesta, Responsabilidades y Censura de Datos
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHabeasInfoModal(true)}
              className="px-2.5 py-1.5 text-[#00FF85] hover:text-white bg-[#07120d] hover:bg-[#10261b] border border-[#00FF85]/40 rounded-sm transition-colors cursor-pointer flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold"
              title="Información legal y Cláusula de Protección de Datos (Ley 1581 de 2012)"
            >
              <Info className="w-4 h-4" />
              <span className="hidden sm:inline">Info / Ley 1581</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-[#888888] hover:text-[#FFFFFF] hover:bg-[#1a1a1a] rounded-sm transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Selector Horizontal de Plantillas Guardadas en la Nube + Botón "+ NUEVA PLANTILLA" siempre visible */}
        <div className="px-5 py-3 bg-[#0a0a0a] border-b border-[#222222] flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0 flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="font-mono text-[10px] uppercase text-[#888888] flex items-center gap-1 mr-1 whitespace-nowrap shrink-0">
              <Layers className="w-3.5 h-3.5" />
              PLANTILLAS ({templates.length}):
            </span>
            {templates.map((tpl) => {
              const isSelected = plantillaActivaId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectExisting(tpl)}
                  className={`px-2.5 py-1 rounded-xs font-mono text-[11px] border transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${isSelected
                    ? 'bg-white text-black border-white font-bold'
                    : 'bg-[#141414] text-[#cccccc] border-[#2e2e2e] hover:border-white'
                    }`}
                >
                  <span>{tpl.nombre}</span>
                  {tpl.activa && (
                    <span
                      className={`text-[9px] uppercase px-1 rounded-xs ${isSelected ? 'bg-black text-[#00FF85]' : 'bg-[#003820] text-[#00FF85]'
                        }`}
                    >
                      Activa
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isCreatingNew && onSelectActiveTemplate && !draft.activa && (
              <button
                type="button"
                onClick={() => onSelectActiveTemplate(draft)}
                className="px-2.5 py-1 rounded-xs font-mono text-[10px] uppercase bg-[#003820] text-[#00FF85] border border-[#00FF85]/50 hover:bg-[#00FF85] hover:text-black font-bold cursor-pointer transition-colors whitespace-nowrap"
              >
                Activar
              </button>
            )}
            <button
              id="btn-nueva-plantilla"
              type="button"
              onClick={handleStartNewTemplate}
              className={`px-3 py-1.5 rounded-xs font-mono text-[11px] uppercase font-bold border transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 ${isCreatingNew
                ? 'bg-[#00FF85] text-black border-[#00FF85] shadow-[0_0_12px_rgba(0,255,133,0.35)]'
                : 'bg-[#141414] hover:bg-white text-white hover:text-black border-[#555555] hover:border-white'
                }`}
              title="Reiniciar formulario para crear una nueva plantilla independiente"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva Plantilla</span>
            </button>
          </div>
        </div>

        {/* Barra de 3 Secciones (Tabs): 1. Plantillas | 2. Preguntas | 3. Activas y Uso */}
        <div className="px-5 py-2.5 bg-[#080808] border-b border-[#222222] grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('plantillas')}
            className={`py-2 px-3 rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all cursor-pointer flex items-center justify-center gap-2 border ${
              activeTab === 'plantillas'
                ? 'bg-white text-black border-white shadow-sm'
                : 'bg-[#121212] text-[#aaaaaa] border-[#262626] hover:text-white hover:border-[#444444]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="truncate">1. Plantillas ({templates.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('preguntas')}
            className={`py-2 px-3 rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all cursor-pointer flex items-center justify-center gap-2 border ${
              activeTab === 'preguntas'
                ? 'bg-white text-black border-white shadow-sm'
                : 'bg-[#121212] text-[#aaaaaa] border-[#262626] hover:text-white hover:border-[#444444]'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span className="truncate">2. Preguntas ({draft.campos.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('activas')}
            className={`py-2 px-3 rounded-sm font-mono text-xs uppercase tracking-wider font-bold transition-all cursor-pointer flex items-center justify-center gap-2 border ${
              activeTab === 'activas'
                ? 'bg-[#00FF85] text-black border-[#00FF85] shadow-sm'
                : 'bg-[#121212] text-[#aaaaaa] border-[#262626] hover:text-[#00FF85] hover:border-[#00FF85]/50'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="truncate">3. Activas y Uso</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-6 text-xs">
          {/* SECCIÓN 1: NOMBRE Y RESPONSABILIDADES */}
          {activeTab === 'plantillas' && (
          <div className="p-4 bg-[#0a0a0a] border border-[#262626] rounded-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-mono text-[11px] uppercase tracking-wider text-white font-bold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#00FF85]" />
                <span>1. Identificación, Responsabilidades y Alcance</span>
              </div>
              {!isCreatingNew && templates.length > 1 && onDeleteTemplate && (
                <button
                  type="button"
                  onClick={() => onDeleteTemplate(draft.id)}
                  className="text-[10px] font-mono text-red-400 hover:text-red-300 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Eliminar plantilla
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block font-mono text-[10px] uppercase text-[#888888]">
                Nombre de la Plantilla *
              </label>
              <input
                type="text"
                value={draft.nombre}
                onChange={(e) => setDraft((prev) => ({ ...prev, nombre: e.target.value }))}
                placeholder="Ej: Censo Territorial Comuna 4 - Diagnóstico Social 2026"
                className="w-full bg-[#141414] text-white text-xs p-2.5 border border-[#333333] focus:border-white rounded-sm outline-none font-sans"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-mono text-[10px] uppercase text-[#888888]">
                Responsabilidades y Alcance (Quién recolecta, finalidad del dato y nivel de acceso) *
              </label>
              <textarea
                rows={3}
                value={draft.responsabilidades}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, responsabilidades: e.target.value }))
                }
                placeholder="Ej: Recolección a cargo de encuestadores acreditados en App Android Votality. Finalidad: caracterización sociodemográfica y priorización de obras barriales. Nivel de acceso: exclusivo para Dirección de Campaña con censura de documentos de identidad."
                className="w-full bg-[#141414] text-white text-xs p-2.5 border border-[#333333] focus:border-white rounded-sm outline-none font-sans resize-y leading-relaxed"
              />
            </div>
          </div>
          )}

          {/* SECCIÓN 2: CAMPOS ESTÁNDAR + PERSONALIZADOS + CENSURA DE DATOS SENSIBLES */}
          {activeTab === 'preguntas' && (
          <div className="space-y-3">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white font-bold flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                <span>2. Campos del Formulario y Censura de Datos Sensibles ({draft.campos.length})</span>
              </span>
              <span className="text-[10px] text-[#888888] font-normal">
                3 Nativos (Nombre, Cédula, Dirección) ·{' '}
                <strong className="text-amber-300">{censoredCount} censurado(s)</strong>
              </span>
            </div>

            <div className="space-y-2">
              {draft.campos.map((field, idx) => {
                const isBase = Boolean(
                  field.nativo || field.isDefault || NATIVE_FIELD_IDS.includes(field.id)
                );
                const isCensored = Boolean(field.censurado ?? field.censurar);
                const isRequired = Boolean(field.obligatorio ?? field.required);
                const isJustAdded = recentlyAddedIds.includes(field.id);
                const fieldType = field.tipo || field.type;
                const fieldOptions = field.opciones || field.options;
                const samplePreview =
                  field.id === 'cedula'
                    ? maskSensitiveValue('1075234567', 'cedula')
                    : field.id === 'direccion'
                      ? maskSensitiveValue('Cra 14 # 22-45', 'direccion')
                      : maskSensitiveValue('Dato sensible ejemplo', field.id);

                return (
                  <div
                    key={field.id}
                    className={`p-3 rounded-sm border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${isJustAdded
                      ? 'bg-[#081710] border-[#00FF85]/60'
                      : isCensored
                        ? 'bg-[#12100a] border-amber-500/50'
                        : 'bg-[#0d0d0d] border-[#222222] hover:border-[#333333]'
                      }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-[#666666] w-5 pt-0.5 shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-white flex items-center flex-wrap gap-1.5">
                          <span>{field.label}</span>
                          {isBase ? (
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 bg-[#1a1a1a] text-white border border-[#444444] rounded-xs flex items-center gap-1 font-bold">
                              <Lock className="w-2.5 h-2.5" />
                              Campo Nativo
                            </span>
                          ) : (
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 bg-[#141414] text-[#aaaaaa] border border-[#2e2e2e] rounded-xs">
                              Personalizado
                            </span>
                          )}
                          {isJustAdded && (
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 bg-[#003820] text-[#00FF85] border border-[#00FF85]/50 rounded-xs font-bold">
                              Vista previa · Nuevo
                            </span>
                          )}
                          {isRequired && (
                            <span className="text-[9px] font-mono text-[#00FF85]">
                              (Obligatorio)
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[#777777] mt-1 flex flex-wrap items-center gap-2">
                          <span>
                            Tipo:{' '}
                            <strong className="text-[#cccccc]">
                              {fieldType === 'text'
                                ? 'Texto (Abierta)'
                                : fieldType === 'number'
                                  ? 'Número'
                                  : fieldType === 'date'
                                    ? 'Fecha'
                                    : fieldType === 'select'
                                      ? 'Lista desplegable'
                                      : fieldType === 'radio'
                                        ? 'Selección única'
                                        : fieldType === 'checkbox'
                                          ? 'Opción múltiple'
                                          : 'Booleano (Sí/No)'}
                            </strong>
                          </span>
                          {fieldOptions && fieldOptions.length > 0 && (
                            <span>• Opciones: [{fieldOptions.join(', ')}]</span>
                          )}
                          {isCensored && (
                            <span className="text-amber-300 bg-amber-950/60 border border-amber-500/40 px-1.5 py-0.5 rounded-xs">
                              Vista censurada: {samplePreview}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {/* Interruptor: Censurar dato sensible */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isCensored}
                        onClick={() => handleToggleCensurar(field.id)}
                        className={`px-2.5 py-1.5 rounded-xs border font-mono text-[10px] uppercase tracking-wider font-bold flex items-center gap-1.5 transition-all cursor-pointer ${isCensored
                          ? 'bg-amber-500 text-black border-amber-400 shadow-sm'
                          : 'bg-[#141414] text-[#999999] border-[#333333] hover:text-white hover:border-[#666666]'
                          }`}
                        title="Enmascara este campo en Padrón, Mapa y Exportaciones"
                      >
                        {isCensored ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                        <span>Censurar dato sensible: {isCensored ? 'ON' : 'OFF'}</span>
                      </button>

                      {!isBase && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleRequired(field.id)}
                            className={`px-2 py-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${isRequired
                              ? 'border-[#00FF85]/50 bg-[#003820] text-[#00FF85] font-bold'
                              : 'border-[#2e2e2e] bg-[#141414] text-[#aaaaaa] hover:text-white'
                              }`}
                            title="Alternar si es obligatorio"
                          >
                            {isRequired ? 'Oblig.' : 'Opc.'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteField(field.id)}
                            className="p-1.5 text-[#777777] hover:text-red-400 hover:bg-red-950/30 rounded-sm transition-colors cursor-pointer"
                            title="Eliminar campo personalizado"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Añadir Pregunta Personalizada */}
            <div className="p-4 sm:p-5 bg-[#0d0d0d] border border-[#333333] rounded-sm space-y-4">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#00FF85] flex items-center gap-2">
                <Plus className="w-4 h-4" />
                Añadir Campo Personalizado a la Plantilla
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-mono text-xs font-semibold text-[#d4d4d4] mb-1.5">
                    Nombre de la pregunta *
                  </label>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Ej: Teléfono de contacto / Necesidad prioritaria"
                    className="w-full bg-[#161616] text-white text-sm px-3.5 py-2.5 border border-[#3d3d3d] focus:border-[#00FF85] placeholder-[#737373] rounded-sm focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-mono text-xs font-semibold text-[#d4d4d4] mb-1.5">
                    Tipo de campo
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as FormField['type'])}
                    className="w-full bg-[#161616] text-white text-sm px-3.5 py-2.5 border border-[#3d3d3d] focus:border-[#00FF85] rounded-sm focus:outline-none font-mono cursor-pointer transition-colors"
                  >
                    <option value="text">Texto (Abierta)</option>
                    <option value="number">Número</option>
                    <option value="date">Fecha</option>
                    <option value="select">Lista desplegable</option>
                    <option value="radio">Selección única</option>
                    <option value="checkbox">Opción múltiple</option>
                    <option value="boolean">Booleano (Sí / No)</option>
                  </select>
                </div>
              </div>

              {(newType === 'select' || newType === 'radio' || newType === 'checkbox') && (
                <div>
                  <label className="block font-mono text-xs font-semibold text-[#d4d4d4] mb-1.5">
                    Opciones de respuesta (separadas por coma) *
                  </label>
                  <input
                    type="text"
                    value={newOptionsText}
                    onChange={(e) => setNewOptionsText(e.target.value)}
                    placeholder="ej. Sí, No, No sabe"
                    className="w-full bg-[#161616] text-white text-sm px-3.5 py-2.5 border border-[#3d3d3d] focus:border-[#00FF85] placeholder-[#737373] rounded-sm focus:outline-none font-mono transition-colors"
                  />
                  <p className="text-[11px] text-[#999999] font-mono mt-1">
                    Ingresa las opciones separadas por coma (ej. Sí, No, No sabe).
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#222222]">
                <div className="flex flex-wrap items-center gap-5">
                  <label className="flex items-center gap-2 cursor-pointer font-mono text-xs text-[#e5e5e5]">
                    <input
                      type="checkbox"
                      checked={newRequired}
                      onChange={(e) => setNewRequired(e.target.checked)}
                      className="w-4 h-4 accent-[#00FF85] cursor-pointer"
                    />
                    <span>Respuesta obligatoria</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-mono text-xs text-amber-300">
                    <input
                      type="checkbox"
                      checked={newCensurar}
                      onChange={(e) => setNewCensurar(e.target.checked)}
                      className="w-4 h-4 accent-amber-400 cursor-pointer"
                    />
                    <span>Censurar dato sensible</span>
                  </label>
                </div>

                <button
                  type="button"
                  id="btn-anadir-campo"
                  onClick={handleAddField}
                  className="px-3.5 py-1.5 font-mono text-xs uppercase tracking-wider rounded-sm transition-all border bg-white text-black border-white hover:bg-[#e5e5e5] font-bold cursor-pointer active:scale-95"
                >
                  + Añadir Campo
                </button>
              </div>
            </div>
          </div>
          )}

          {/* SECCIÓN 3: PLANTILLAS ACTIVAS Y USO EN ENCUESTAS */}
          {activeTab === 'activas' && (
            <div className="space-y-4">
              <div className="p-4 bg-[#0a0a0a] border border-[#262626] rounded-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-mono text-xs uppercase tracking-wider text-[#00FF85] font-bold flex items-center gap-2">
                    <BarChart3 className="w-4 h-4" />
                    <span>Plantillas Activas y Uso en Encuestas ({surveys.length} totales)</span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {templates.map((tpl) => {
                    const isAct = tpl.activa || tpl.id === activeTemplate?.id;
                    const usageCount = surveys.filter(
                      (s: any) =>
                        s.plantillaId === tpl.id ||
                        (!s.plantillaId && isAct)
                    ).length;

                    return (
                      <div
                        key={tpl.id}
                        className={`p-3.5 rounded-sm border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isAct
                            ? 'bg-[#07120d] border-[#00FF85]/50'
                            : 'bg-[#111111] border-[#262626]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-white">{tpl.nombre}</span>
                            {isAct ? (
                              <span className="px-2 py-0.5 bg-[#00FF85] text-black font-mono text-[10px] font-bold uppercase rounded-xs">
                                Activa
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-[#1a1a1a] text-[#888888] border border-[#333333] font-mono text-[10px] uppercase rounded-xs">
                                Inactiva
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-mono text-[#999999]">
                            {tpl.campos?.length || 0} preguntas configuradas
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="px-3 py-1.5 bg-[#161616] border border-[#2e2e2e] rounded-sm text-right">
                            <span className="block text-[10px] font-mono uppercase text-[#888888]">
                              Encuestas realizadas
                            </span>
                            <span className="text-base font-mono font-bold text-[#00FF85]">
                              {usageCount}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {validationError && (
            <div className="p-3 bg-red-950/40 border border-red-500 text-red-200 font-mono text-xs rounded-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#262626] bg-[#0a0a0a] flex items-center justify-between">
          <button
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 text-xs font-mono uppercase tracking-wider text-[#888888] hover:text-white cursor-pointer"
          >
            Cerrar
          </button>

          <button
            id="btn-guardar-esquema"
            onClick={handleSave}
            disabled={isSaving}
            className="px-5 py-2.5 bg-white text-black hover:bg-[#e5e5e5] font-mono text-xs uppercase tracking-wider font-bold rounded-sm flex items-center gap-2 cursor-pointer shadow-md transition-all active:scale-95 disabled:opacity-60"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Guardando en Nube...</span>
              </>
            ) : hasSaved ? (
              <>
                <Check className="w-4 h-4" />
                <span>¡Plantilla Guardada en Nube!</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{isCreatingNew ? 'Crear y Activar Plantilla' : 'Guardar Plantilla en Nube'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Modal informativo (i): Cláusula Habeas Data - Ley 1581 de 2012 */}
      {showHabeasInfoModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-xl bg-[#07120d] border border-[#00FF85]/50 rounded-sm shadow-[0_0_50px_rgba(0,255,133,0.18)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1f4d38]">
              <div className="font-mono text-xs uppercase tracking-wider text-[#00FF85] font-bold flex items-center gap-2">
                <Scale className="w-4 h-4" />
                <span>Cláusula Obligatoria de Protección de Datos (Ley 1581 de 2012)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowHabeasInfoModal(false)}
                className="p-1 text-[#888888] hover:text-white rounded-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block font-mono text-[10px] uppercase text-[#a3d9bf]">
                Título de la Cláusula Legal
              </label>
              <input
                type="text"
                value={draft.habeasData.titulo}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    habeasData: { ...prev.habeasData, titulo: e.target.value },
                  }))
                }
                className="w-full bg-[#0d1813] text-white text-xs p-2 border border-[#1f4d38] focus:border-[#00FF85] rounded-sm outline-none font-sans"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-mono text-[10px] uppercase text-[#a3d9bf]">
                Texto Legal de Autorización de Tratamiento de Datos Personales *
              </label>
              <textarea
                rows={4}
                value={draft.clausula_habeas_data ?? draft.habeasData.textoLegal}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) => ({
                    ...prev,
                    clausula_habeas_data: val,
                    habeasData: { ...prev.habeasData, textoLegal: val },
                  }));
                }}
                className="w-full bg-[#0d1813] text-[#e5f5ec] text-xs p-2.5 border border-[#1f4d38] focus:border-[#00FF85] rounded-sm outline-none font-sans leading-relaxed"
              />
            </div>

            <div className="p-3 bg-black/60 border border-[#1f4d38] rounded-sm flex items-start gap-2.5">
              <CheckSquare className="w-4 h-4 text-[#00FF85] shrink-0 mt-0.5" />
              <div className="text-[11px] font-mono text-[#cccccc] leading-relaxed">
                <strong className="text-white">Validación bloqueante en App Móvil Android:</strong>{' '}
                El encuestador deberá marcar obligatoriamente la casilla{' '}
                <span className="text-[#00FF85]">
                  &quot;El ciudadano leyó y autorizó el tratamiento de sus datos personales (Ley 1581 de 2012)&quot;
                </span>{' '}
                antes de poder guardar o sincronizar cualquier registro hacia la nube.
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#1f4d38]">
              <button
                type="button"
                onClick={() => setShowHabeasInfoModal(false)}
                className="px-4 py-2 bg-[#00FF85] text-black hover:bg-[#33ff9e] font-mono text-xs font-bold uppercase rounded-sm cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
