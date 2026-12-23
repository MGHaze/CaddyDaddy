import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

interface PrivacyValueProps {
  value: string;
  blurred: boolean;
  revealable?: boolean;
  revealTitle?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
  valueClassName?: string;
}

export function PrivacyValue({
  value,
  blurred,
  revealable = false,
  revealTitle,
  prefix,
  suffix,
  className,
  valueClassName,
}: PrivacyValueProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!blurred) setRevealed(false);
  }, [blurred]);

  const canToggle = blurred && revealable;
  const isBlurred = blurred && !revealed;

  const handleToggle = (e: MouseEvent) => {
    if (!canToggle) return;
    e.stopPropagation();
    setRevealed((prev) => !prev);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!canToggle) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      setRevealed((prev) => !prev);
    }
  };

  return (
    <span className={cn("inline-flex min-w-0 items-center font-mono-code", className)}>
      {prefix && <span className="shrink-0">{prefix}</span>}
      {canToggle ? (
        <span
          role="button"
          tabIndex={0}
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
          title={revealTitle}
          className="inline-flex min-w-0 cursor-pointer items-center rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className={cn(
              "truncate transition-[filter] duration-150",
              isBlurred && "privacy-blur",
              valueClassName
            )}
          >
            {value}
          </span>
        </span>
      ) : (
        <span className={cn("truncate", isBlurred && "privacy-blur", valueClassName)}>
          {value}
        </span>
      )}
      {suffix && <span className="shrink-0">{suffix}</span>}
    </span>
  );
}
