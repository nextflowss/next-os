import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * @typedef {Object} SearchableSelectOption
 * @property {string} value
 * @property {string} label
 * @property {string} [description]
 * @property {string[]} [keywords]
 */

/**
 * @typedef {Object} SearchableSelectProps
 * @property {string} value
 * @property {(value: string) => void} onChange
 * @property {SearchableSelectOption[]} options
 * @property {string} [placeholder]
 * @property {string} [searchPlaceholder]
 * @property {string} [emptyText]
 * @property {boolean} [disabled]
 * @property {string} [className]
 */

/** @param {SearchableSelectProps} props */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Selecionar...",
  searchPlaceholder = "Buscar...",
  emptyText = "Nenhum resultado encontrado.",
  disabled,
  className,
}) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "w-full justify-between rounded-xl border-border bg-secondary px-4 py-2.5 text-sm font-normal text-foreground hover:bg-secondary hover:text-foreground",
            !selected && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate text-left">{selected?.label || placeholder}</span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] border-border bg-card p-0 text-foreground" align="start">
        <Command className="bg-card text-foreground">
          <CommandInput placeholder={searchPlaceholder} className="text-foreground placeholder:text-muted-foreground" />
          <CommandList>
            <CommandEmpty className="text-muted-foreground">{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={[option.label, option.description, ...(option.keywords || [])].filter(Boolean).join(" ")}
                  onSelect={() => { onChange(option.value); setOpen(false); }}
                  className="cursor-pointer text-foreground aria-selected:bg-secondary aria-selected:text-foreground data-[selected=true]:bg-secondary data-[selected=true]:text-foreground"
                >
                  <Check className={cn("h-4 w-4", value === option.value ? "opacity-100" : "opacity-0")} />
                  <div className="min-w-0">
                    <p className="truncate">{option.label}</p>
                    {option.description ? <p className="truncate text-xs text-muted-foreground">{option.description}</p> : null}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
