import { buttonVariants } from '@heroui/styles';
import { ArrowLeft, Compass } from 'lucide-react';
import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-xl items-center justify-center px-6 py-16">
      <div className="grid justify-items-center gap-4 text-center">
        <Compass className="size-10 text-muted" aria-hidden />
        <div className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Page introuvable</h1>
          <p className="text-sm text-muted">
            La page que vous demandez n&apos;existe pas ou a été déplacée.
          </p>
        </div>
        <Link to="/" className={buttonVariants({ variant: 'primary' })}>
          <ArrowLeft aria-hidden />
          Retour à mes voyages
        </Link>
      </div>
    </main>
  );
}
