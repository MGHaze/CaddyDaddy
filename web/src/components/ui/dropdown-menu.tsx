import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;

export function DropdownMenuContent({
  className,
  align = "end",
  sideOffset = 8,
  children,
  ...props
}: ComponentProps<typeof BaseMenu.Popup> & {
  align?: "start" | "center" | "end";
  sideOffset?: number;
}) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner align={align} sideOffset={sideOffset} className="z-50">
        <BaseMenu.Popup
          className={cn(
            "min-w-[230px] rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-[0_14px_34px_rgba(0,0,0,0.14)] outline-none transition-all duration-120 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 dark:shadow-[0_18px_40px_rgba(0,0,0,0.55)]",
            className
          )}
          {...props}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export function DropdownMenuItem({
  className,
  variant = "default",
  ...props
}: ComponentProps<typeof BaseMenu.Item> & {
  variant?: "default" | "destructive" | "accent";
}) {
  return (
    <BaseMenu.Item
      className={cn(
        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-sm font-medium outline-none select-none transition-colors data-[highlighted]:bg-secondary",
        variant === "default" && "text-foreground",
        variant === "accent" && "text-primary",
        variant === "destructive" && "text-destructive data-[highlighted]:bg-destructive/10",
        className
      )}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({ className }: { className?: string }) {
  return <BaseMenu.Separator className={cn("my-1.5 h-px bg-border", className)} />;
}
