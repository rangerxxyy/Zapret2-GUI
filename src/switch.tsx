import { useId } from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

export function Switch({
  label,
  description,
  ...props
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="setting-switch" data-disabled={props.disabled || undefined}>
      <div>
        <label htmlFor={id}>{label}</label>
        {description && <span id={id + "-description"}>{description}</span>}
      </div>
      <SwitchPrimitive.Root
        {...props}
        id={id}
        data-slot="switch"
        aria-describedby={description ? id + "-description" : undefined}
      >
        <SwitchPrimitive.Thumb data-slot="switch-thumb" />
      </SwitchPrimitive.Root>
    </div>
  );
}
