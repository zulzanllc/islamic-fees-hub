import { forwardRef, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { formatPortalDate } from "@/lib/formatDate";
import { cn } from "@/lib/utils";

type Props = Omit<ComponentProps<typeof Input>, "type"> & {
  onValueChange?: (isoDate: string) => void;
};

/** Keep native calendar validation and ISO values, with a consistent visible date label. */
export const DateInput = forwardRef<HTMLInputElement, Props>(function DateInput(
  { value, defaultValue, className, disabled, onChange, onValueChange, onClick, ...props }, ref,
) {
  const [internalValue, setInternalValue] = useState(() => String(defaultValue ?? ""));
  const displayed = String(value ?? internalValue);
  return <div className={cn("relative", className)}>
    <Input {...props} ref={ref} type="date" value={value} defaultValue={defaultValue} disabled={disabled}
      className={cn("w-full text-transparent caret-transparent [&::-webkit-datetime-edit]:opacity-0 [&::-webkit-calendar-picker-indicator]:opacity-100", className)}
      onChange={event => { if (value === undefined) setInternalValue(event.target.value); onChange?.(event); onValueChange?.(event.target.value); }}
      onClick={event => {
        onClick?.(event);
        if (!event.defaultPrevented && !props.readOnly && !disabled) {
          try { event.currentTarget.showPicker?.(); } catch { /* Native icon/keyboard remains available. */ }
        }
      }} />
    <span aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 left-3 right-8 flex items-center overflow-hidden whitespace-nowrap text-xs sm:text-sm", displayed && !disabled ? "text-foreground" : "text-muted-foreground")}>
      {displayed ? formatPortalDate(displayed) : "dd-MMM-yyyy"}
    </span>
  </div>;
});
