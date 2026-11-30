import { CampaignPlansModal } from '../landing/CampaignPlansModal';

interface VotalityUpgradeModalProps {
  onClose: () => void;
  onSelectTier: (tierId: string) => void;
}

export function VotalityUpgradeModal({ onClose, onSelectTier }: VotalityUpgradeModalProps) {
  return (
    <CampaignPlansModal
      isOpen
      title="Cambiar licencia de campaña"
      onClose={onClose}
      onSelectPlan={(plan) => onSelectTier(plan.codigo.toLowerCase())}
    />
  );
}
