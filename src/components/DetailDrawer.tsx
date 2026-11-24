import { Drawer } from '@heroui/react';
import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

export function DetailDrawer({
  onClose,
  title,
  description,
  className,
  children,
}: {
  onClose: () => void;
  title: ReactNode;
  description: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <Drawer isOpen onOpenChange={(open) => !open && onClose()}>
      <Drawer.Backdrop isDismissable>
        <Drawer.Content placement="right">
          <Drawer.Dialog
            aria-labelledby={titleId} aria-describedby={descriptionId}
            className={cn('w-full sm:max-w-lg', className)}
          >
            <Drawer.CloseTrigger aria-label="Fermer la fiche" />
            <Drawer.Header className="pr-8">
              <Drawer.Heading id={titleId}>{title}</Drawer.Heading>
              <p id={descriptionId} className="text-sm text-muted">{description}</p>
            </Drawer.Header>
            <Drawer.Body>{children}</Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
