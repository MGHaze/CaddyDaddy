import { type ReactNode } from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  className?: string;
  children: ReactNode;
}

export function ModalDialog({
  open,
  onOpenChange,
  title,
  subtitle,
  className,
  children,
}: DialogProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <BaseDialog.Popup
            className={cn(
              "flex max-h-[92dvh] w-full max-w-[524px] flex-col gap-6 overflow-hidden rounded-t-4xl border border-border bg-card py-6 text-card-foreground shadow-[0_18px_40px_rgba(0,0,0,0.12)] transition-all duration-150 data-[ending-style]:translate-y-2 data-[ending-style]:opacity-0 data-[starting-style]:translate-y-2 data-[starting-style]:opacity-0 sm:rounded-4xl sm:py-7 dark:shadow-[0_20px_44px_rgba(0,0,0,0.5)]",
              className
            )}
          >
            <div className="flex shrink-0 items-start justify-between gap-4 px-6 sm:px-7">
              <div className="flex flex-col gap-1.5">
                <BaseDialog.Title className="text-[18px] leading-6 font-semibold tracking-[-0.02em] text-foreground">
                  {title}
                </BaseDialog.Title>
                {subtitle && (
                  <BaseDialog.Description className="text-sm leading-5 text-muted-foreground">
                    {subtitle}
                  </BaseDialog.Description>
                )}
              </div>
              <BaseDialog.Close
                aria-label="Close"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md bg-secondary text-foreground transition-colors hover:bg-secondary/80 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </BaseDialog.Close>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 sm:px-7">
              {children}
            </div>
          </BaseDialog.Popup>
        </div>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
