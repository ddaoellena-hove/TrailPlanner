import { Label, ListBox, Select } from '@heroui/react';

export function SelectField<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: T | null;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
  placeholder?: string;
}) {
  return (
    <Select
      className="grid min-w-0 gap-1.5"
      value={value}
      placeholder={placeholder}
      onChange={(key) => {
        const option = options.find(({ id }) => id === key);
        if (option) onChange(option.id);
      }}
    >
      <Label>{label}</Label>
      <Select.Trigger id={id}>
        <Select.Value className="min-w-0 truncate" />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover className="max-w-[min(32rem,calc(100vw-2rem))]">
        <ListBox items={options}>
          {(option) => (
            <ListBox.Item id={option.id} textValue={option.label}>
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          )}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
