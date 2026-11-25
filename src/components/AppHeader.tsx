import { buttonVariants } from '@heroui/styles';
import { Compass, Moon, Settings, Sun } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { Link } from 'react-router';
import { SettingsDialog } from '@/components/SettingsDialog';
import { Button } from '@heroui/react';
import { useSettings } from '@/lib/hooks';

export function AppHeader() {
  const { resolvedTheme, setTheme } = useTheme();
  const settings = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isDark = resolvedTheme === 'dark';

  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-6">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <Logo />
          Itinera
        </Link>
        <div className="flex items-center gap-1">
          <Link className={buttonVariants({ variant: 'ghost', size: 'sm' })} to="/decouvrir">
            Découvrir
          </Link>
          <Link className={buttonVariants({ variant: 'ghost', size: 'sm' })} to="/randos">
            Mes randos
          </Link>
          <Link className={buttonVariants({ variant: 'ghost', size: 'sm' })} to="/journal">
            Journal
          </Link>
          <Link
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            to="/go"
            title="Mode terrain hors-ligne"
          >
            <Compass className="size-4" aria-hidden />
            Go
          </Link>
          <Button
            variant="ghost"
            isIconOnly
            aria-label="Réglages"
            onPress={() => setSettingsOpen(true)}
          >
            <Settings aria-hidden />
          </Button>
          <Button
            variant="ghost"
            isIconOnly
            aria-label={isDark ? 'Passer en thème clair' : 'Passer en thème sombre'}
            onPress={() => setTheme(isDark ? 'light' : 'dark')}
          >
            {isDark ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </Button>
        </div>
      </div>
      {settingsOpen && (
        <SettingsDialog settings={settings} onClose={() => setSettingsOpen(false)} />
      )}
    </header>
  );
}
