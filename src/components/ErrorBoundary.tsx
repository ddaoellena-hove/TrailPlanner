import { Button, Card } from '@heroui/react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erreur de rendu interceptée par ErrorBoundary :', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-xl items-center justify-center px-6 py-12">
          <Card role="alert" className="w-full border border-danger/40">
            <Card.Header className="flex flex-row items-center gap-3">
              <AlertTriangle className="size-5 shrink-0 text-danger" aria-hidden />
              <Card.Title className="text-lg">Une erreur inattendue est survenue</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-4">
              <p className="text-sm text-muted">
                L&apos;affichage de cette page a été interrompu. Vous pouvez recharger la page pour
                reprendre votre session.
              </p>
              {this.state.error.message && (
                <p className="rounded-md bg-default px-3 py-2 font-mono text-xs text-danger">
                  {this.state.error.message}
                </p>
              )}
              <div>
                <Button onPress={() => window.location.reload()}>
                  <RotateCw className="size-4" aria-hidden />
                  Recharger la page
                </Button>
              </div>
            </Card.Content>
          </Card>
        </main>
      );
    }

    return this.props.children;
  }
}
