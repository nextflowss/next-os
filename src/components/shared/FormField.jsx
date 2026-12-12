import { cn } from "@/lib/utils";

export const formControlClassName =
  "os-form-control w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-next-pink/50 disabled:cursor-not-allowed disabled:opacity-50";

export function FormField({
  label,
  htmlFor = undefined,
  error = undefined,
  required = false,
  description = undefined,
  className = undefined,
  children,
}) {
  return (
    <label htmlFor={htmlFor} className={cn("block", className)}>
      <span className="os-field-label mb-1 block text-xs font-semibold text-foreground">
        {label}
        {required ? " *" : ""}
      </span>
      {children}
      {description ? <p className="os-field-help mt-1 text-xs text-muted-foreground">{description}</p> : null}
      {error ? <p aria-live="polite" className="os-field-help mt-1 text-xs text-red-400">{error}</p> : null}
    </label>
  );
}
