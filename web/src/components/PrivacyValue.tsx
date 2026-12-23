import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input, type InputProps } from "./ui/input";
import { Textarea, type TextareaProps } from "./ui/textarea";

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
  revealable = true,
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
    e.preventDefault();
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

interface PrivacyInputProps extends InputProps {
  blurred: boolean;
  revealTitle?: string;
  hideTitle?: string;
}

export function PrivacyInput({
  blurred,
  revealTitle,
  hideTitle,
  className,
  readOnly,
  ...props
}: PrivacyInputProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!blurred) setRevealed(false);
  }, [blurred]);

  const isBlurred = blurred && !revealed;

  return (
    <div className="relative flex-1 min-w-0">
      <Input
        {...props}
        readOnly={readOnly || isBlurred}
        tabIndex={isBlurred ? -1 : props.tabIndex}
        className={cn(
          "transition-[filter] duration-150",
          isBlurred && "privacy-blur",
          blurred && revealed && "pr-10",
          className
        )}
      />
      {isBlurred && (
        <button
          type="button"
          onClick={() => setRevealed(true)}
          title={revealTitle}
          aria-label={revealTitle}
          className="absolute inset-0 cursor-pointer rounded-lg bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
      {blurred && revealed && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setRevealed(false)}
          title={hideTitle}
          aria-label={hideTitle}
          className="absolute top-1/2 right-1.5 inline-flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <EyeOff className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

interface PrivacyTextareaProps extends TextareaProps {
  blurred: boolean;
  revealTitle?: string;
  hideTitle?: string;
}

export function PrivacyTextarea({
  blurred,
  revealTitle,
  hideTitle,
  className,
  readOnly,
  ...props
}: PrivacyTextareaProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!blurred) setRevealed(false);
  }, [blurred]);

  const isBlurred = blurred && !revealed;

  return (
    <div className="relative">
      <Textarea
        {...props}
        readOnly={readOnly || isBlurred}
        tabIndex={isBlurred ? -1 : props.tabIndex}
        className={cn(
          "transition-[filter] duration-150",
          isBlurred && "privacy-blur",
          blurred && revealed && "pr-10",
          className
        )}
      />
      {isBlurred && (
        <button
          type="button"
          onClick={() => setRevealed(true)}
          title={revealTitle}
          aria-label={revealTitle}
          className="absolute inset-0 cursor-pointer rounded-lg bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
      {blurred && revealed && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setRevealed(false)}
          title={hideTitle}
          aria-label={hideTitle}
          className="absolute top-2 right-2 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <EyeOff className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
