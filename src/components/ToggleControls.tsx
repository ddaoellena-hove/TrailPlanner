import { Checkbox, type CheckboxProps, Switch, type SwitchProps } from '@heroui/react';
import type { ReactNode } from 'react';

export function CheckControl(props: CheckboxProps) {
  return (
    <Checkbox {...props}>
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

export function SwitchControl({ children, ...props }: Omit<SwitchProps, 'children'> & { children?: ReactNode }) {
  return (
    <Switch {...props}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        {children}
      </Switch.Content>
    </Switch>
  );
}
