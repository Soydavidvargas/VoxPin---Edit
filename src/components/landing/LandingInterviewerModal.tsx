import React from 'react';
import { X, Smartphone, ShieldCheck } from 'lucide-react';

interface LandingInterviewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJoined?: (encuestador: {
    id: string;
    name: string;
    username: string;
    sessionToken: string;
    role: string;
    projectName?: string;
    campaignName?: string;
    director?: string;
  }) => void;
}

export const LandingInterviewerModal: React.FC<LandingInterviewerModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md select-none font-mono animate-in fade-in duration-150">
      <div className="bg-[#0c0c0c] border border-[#2e2e2e] w-full max-w-md rounded-sm shadow-[0_0_50px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#111111] border-b border-[#222222] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#00FF85] text-xs font-bold uppercase tracking-wider">
            <Smartphone className="w-4 h-4" />
            <span>Acceso Encuestadores</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#888888] hover:text-white rounded-sm transition-colors cursor-pointer"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#00FF85]/10 border border-[#00FF85]/40 flex items-center justify-center">
            <Smartphone className="w-6 h-6 text-[#00FF85]" />
          </div>

          <p className="text-base font-sans font-semibold text-white leading-relaxed">
            Por favor instala la app desde la PlayStore, solo Android.
          </p>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-[#141414] border border-[#2a2a2a] text-[11px] text-[#aaaaaa]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#00FF85]" />
            <span>Disponible exclusivamente para dispositivos Android</span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0a0a0a] border-t border-[#222222] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-[#00FF85] hover:bg-[#33ff9e] text-black text-xs font-bold uppercase tracking-wider rounded-sm transition-colors cursor-pointer"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
