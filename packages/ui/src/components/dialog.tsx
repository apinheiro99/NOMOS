import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./ui.tsx";

/** Modal built on the native dialog: focus trap, Escape and focus return come from the browser. Mount it to open it. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Layout effect: the dialog must close while it is still in the page, or the browser cannot give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

type Confirm = { title: string; action: string; cancel?: string; disabled?: boolean; onConfirm: () => void; onClose: () => void; children: ReactNode };
/** Asks before destroying something. The focus starts on the button that keeps it. */
export const ConfirmDialog = ({ title, action, cancel = "Cancel", disabled, onConfirm, onClose, children }: Confirm) => (
  <Dialog title={title} onClose={onClose}>
    <div className="body">
      {children}
      <footer>
        <Button autoFocus onClick={onClose}>{cancel}</Button>
        <Button weight="destructive" disabled={disabled} onClick={onConfirm}>{action}</Button>
      </footer>
    </div>
  </Dialog>
);
