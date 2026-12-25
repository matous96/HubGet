import { AnimatePresence, motion } from "motion/react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useOverlay } from "@/hooks/useOverlay";
import { SETTLE } from "@/lib/motion";
import { Button } from "./Button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Modální potvrzovací dialog (Esc zavře). */
export function ConfirmDialog({ open, title, confirmLabel, danger, onConfirm, onClose }: ConfirmDialogProps) {
  const { t } = useTranslation();

  const dialog = useRef<HTMLDivElement>(null);
  useOverlay(open, (e) => e.key === "Escape" && onClose(), dialog);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            ref={dialog}
            role="alertdialog"
            aria-modal
            tabIndex={-1}
            className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-card-hover"
            initial={{ scale: 0.94, y: 8 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.94, y: 8 }}
            transition={SETTLE}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-base font-semibold">{title}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t("package.cancel")}
              </Button>
              <Button
                variant={danger ? "danger" : "primary"}
                autoFocus
                onClick={() => {
                  onConfirm();
                  onClose();
                }}
              >
                {confirmLabel}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
