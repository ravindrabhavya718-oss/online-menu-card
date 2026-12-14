import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  lightDismiss?: boolean;
}

/**
 * Accessible modal using native HTML <dialog> with showModal(),
 * inert backdrop, Esc handling, and overscroll containment.
 */
export function ModalDialog({ open, onClose, title, children, lightDismiss = true }: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...(lightDismiss ? { closedby: 'any' } : { closedby: 'closerequest' })}
      onClick={(e) => {
        if (!lightDismiss) return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) dialog.close();
      }}
      className="w-[min(94vw,42rem)] rounded-2xl border border-[#C9A45C]/30 bg-[#FAF7F2] text-[#141416] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[#E4DCCD] bg-[#141416] px-5 py-4 text-[#FAF7F2]">
        <h1 id={titleId} className="font-display text-2xl font-semibold tracking-wide text-[#E6C98B]">
          {title}
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close dialog"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#FAF7F2] transition hover:bg-white/10"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="max-h-[calc(90svh-5rem)] overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}
