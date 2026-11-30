import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { TutorialVideos } from '../ui/TutorialVideos';

interface VotalityTutorialModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function VotalityTutorialModal({ isOpen, onClose }: VotalityTutorialModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && dialog && !dialog.open) dialog.showModal();
    if (!isOpen && dialog?.open) dialog.close();
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby="tutorial-heading"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-lg border border-neutral-700 bg-neutral-950 p-4 font-sans text-white backdrop:bg-black/80 sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="tutorial-heading" className="text-xl font-bold">Ayuda en video</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ayuda"
          className="grid size-11 place-items-center rounded-md text-neutral-200 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      {isOpen && <TutorialVideos />}
    </dialog>
  );
}
