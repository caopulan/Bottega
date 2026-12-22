import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
export function BotSelect({
  label,
  value,
  options,
  size,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  size?: "default" | "sm" | "compact" | "xs" | undefined;
  disabled?: boolean | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
      }}
    >
      <SelectTrigger aria-label={label} size={size}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectPopup>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
