import { AlertDialog, Button } from '@heroui/react';
import { useId } from 'react';

export function ConfirmationDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <AlertDialog isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={false}>
        <AlertDialog.Container placement="center">
          <AlertDialog.Dialog aria-labelledby={titleId} aria-describedby={descriptionId}>
            <AlertDialog.Header>
              <AlertDialog.Heading id={titleId}>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p id={descriptionId}>{description}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button autoFocus slot="close" variant="tertiary">Annuler</Button>
              <Button variant="danger" onPress={onConfirm}>{confirmLabel}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}
