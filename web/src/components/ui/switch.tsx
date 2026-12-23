import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  className,
  "aria-label": ariaLabel,
}: SwitchProps) {
  return (
    <BaseSwitch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex h-5 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        "bg-input border border-border data-[checked]:border-transparent data-[checked]:bg-primary",
        className
      )}
    >
      <BaseSwitch.Thumb
        className={cn(
          "pointer-events-none block h-4 w-6 rounded-full shadow-sm transition-transform duration-150",
          "bg-background dark:bg-muted-foreground data-[checked]:translate-x-4 data-[checked]:bg-white dark:data-[checked]:bg-[#0a0a0a]"
        )}
      />
    </BaseSwitch.Root>
  );
}
