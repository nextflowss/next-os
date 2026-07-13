import { cn } from "@/lib/utils";

export const formControlClassName =
  "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-next-pink/50 disabled:cursor-not-allowed disabled:opacity-50";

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
      <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
        {label}
        {required ? " *" : ""}
      </span>
      {children}
      {description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}
      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : null}
    </label>
  );
}
