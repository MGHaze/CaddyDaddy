import type { ReactNode } from "react";
import { ModalDialog } from "./ui/dialog";

interface SheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

export function Sheet({ title, subtitle, onClose, children }: SheetProps) {
  return (
    <ModalDialog
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      subtitle={subtitle}
    >
      {children}
    </ModalDialog>
  );
}
