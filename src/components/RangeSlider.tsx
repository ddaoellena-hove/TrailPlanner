import { Label, Slider, type SliderProps } from '@heroui/react';

type RangeSliderProps = Omit<SliderProps, 'children' | 'value' | 'onChange' | 'onChangeEnd'> & {
  label: string;
  output: string;
  value: number;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
};

export function RangeSlider({
  label,
  output,
  value,
  onChange,
  onChangeEnd,
  ...props
}: RangeSliderProps) {
  return (
    <Slider
      {...props}
      value={value}
      onChange={(next) => {
        if (typeof next === 'number') onChange(next);
      }}
      onChangeEnd={(next) => {
        if (typeof next === 'number') onChangeEnd?.(next);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <Slider.Output className="font-mono text-xs font-medium">{output}</Slider.Output>
      </div>
      <Slider.Track>
        <Slider.Fill />
        <Slider.Thumb
          onKeyUp={(event) => {
            // Les flèches modifient le champ natif sans déclencher onChangeEnd.
            if (event.key.startsWith('Arrow')) onChangeEnd?.(value);
          }}
        />
      </Slider.Track>
    </Slider>
  );
}
