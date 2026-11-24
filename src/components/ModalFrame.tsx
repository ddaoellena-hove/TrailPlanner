import { Modal } from '@heroui/react';
import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

export function ModalFrame({
  isOpen,
  onOpenChange,
  title,
  description,
  trigger,
  className,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  trigger?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
      {trigger}
      <Modal.Backdrop isDismissable>
        <Modal.Container placement="center" scroll="inside">
          <Modal.Dialog aria-labelledby={titleId} aria-describedby={descriptionId} className={cn('sm:max-w-lg', className)}>
            <Modal.CloseTrigger aria-label="Fermer la fenêtre" />
            <Modal.Header className="pr-8">
              <Modal.Heading id={titleId}>{title}</Modal.Heading>
              <p id={descriptionId} className="text-sm text-muted">{description}</p>
            </Modal.Header>
            <Modal.Body className="grid gap-4">{children}</Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
