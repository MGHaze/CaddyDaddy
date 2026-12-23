import { cn } from "@/lib/utils";

interface PrivacyValueProps {
  value: string;
  blurred: boolean;
  prefix?: string;
  suffix?: string;
  className?: string;
  valueClassName?: string;
}

export function PrivacyValue({
  value,
  blurred,
  prefix,
  suffix,
  className,
  valueClassName,
}: PrivacyValueProps) {
  return (
    <span className={cn("inline-flex min-w-0 items-center font-mono-code", className)}>
      {prefix && <span className="shrink-0">{prefix}</span>}
      <span className={cn("truncate", blurred && "privacy-blur", valueClassName)}>
        {value}
      </span>
      {suffix && <span className="shrink-0">{suffix}</span>}
    </span>
  );
}
