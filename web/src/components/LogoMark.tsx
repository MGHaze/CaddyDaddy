import { cn } from "@/lib/utils";

interface LogoMarkProps {
  className?: string;
}

const STEPPED_PATH =
  "M 30.4 14 L 21 14 A 14 14 0 0 0 21 42 L 32.2 42 L 36.75 29 L 43 29 A 7 7 0 0 1 43 43 L 36.05 43 L 33.6 50 L 43 50 A 14 14 0 0 0 43 22 L 31.8 22 L 27.25 35 L 21 35 A 7 7 0 0 1 21 21 L 27.95 21 Z";

export function LogoMark({ className }: LogoMarkProps) {
  return (
    <svg
      viewBox="7 14 50 36"
      fill="none"
      aria-hidden="true"
      className={cn("h-[18px] w-6 shrink-0 text-primary", className)}
    >
      <path d={STEPPED_PATH} fill="currentColor" className="logo-cd-path" />
    </svg>
  );
}
