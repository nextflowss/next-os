import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  required?: boolean;
  description?: string;
  className?: string;
  children: ReactNode;
}

export const formControlClassName =
  "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white outline-none transition-colors placeholder:text-white/20 focus:border-next-pink/50 disabled:cursor-not-allowed disabled:opacity-50";

export function FormField({
  label,
  htmlFor,
  error,
  required,
  description,
  className,
  children,
}: FormFieldProps) {
  return (
    <label htmlFor={htmlFor} className={cn("block", className)}>
      <span className="mb-1 block text-xs uppercase tracking-widest text-white/40">
        {label}
        {required ? " *" : ""}
      </span>

      {children}

      {description ? <p className="mt-1 text-xs text-white/30">{description}</p> : null}
      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : null}
    </label>
  );
}
