import { Button, Dropdown, Tooltip } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { Check, Compass, Menu, Moon, Settings, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { Logo } from '@/components/Logo';
import { SettingsDialog } from '@/components/SettingsDialog';
import { useSettings } from '@/lib/hooks';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  icon?: 'compass';
  title?: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Voyages', end: true },
  { to: '/decouvrir', label: 'Découvrir' },
  { to: '/randos', label: 'Mes randos' },
  { to: '/journal', label: 'Journal' },
  { to: '/go', label: 'Go', icon: 'compass', title: 'Mode terrain hors-ligne' },
];

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function AppHeader() {
  const { resolvedTheme, setTheme } = useTheme();
  const settings = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isDark = resolvedTheme === 'dark';

  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <Logo />
          Itinera
        </Link>
        <div className="flex items-center gap-1">
          <nav aria-label="Navigation principale" className="flex items-center gap-1">
            <div className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={item.title}
                  className={({ isActive }) =>
                    buttonVariants({
                      variant: 'ghost',
                      size: 'sm',
                      className: isActive ? 'bg-default text-foreground font-medium' : 'text-muted',
                    })
                  }
                >
                  {item.icon === 'compass' && <Compass className="size-4" aria-hidden />}
                  {item.label}
                </NavLink>
              ))}
            </div>
            <div className="md:hidden">
              <Dropdown>
                <Button
                  variant="ghost"
                  isIconOnly
                  className="min-h-10 min-w-10"
                  aria-label="Menu de navigation"
                >
                  <Menu aria-hidden />
                </Button>
                <Dropdown.Popover placement="bottom end">
                  <Dropdown.Menu aria-label="Menu de navigation">
                    {NAV_ITEMS.map((item) => {
                      const active = isNavItemActive(pathname, item);
                      return (
                        <Dropdown.Item
                          key={item.to}
                          id={item.to}
                          textValue={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={
                            active ? 'min-h-10 bg-default font-semibold text-accent' : 'min-h-10'
                          }
                          onAction={() => navigate(item.to)}
                        >
                          {item.icon === 'compass' && <Compass className="size-4" aria-hidden />}
                          <span className="flex-1">{item.label}</span>
                          {active && <Check className="size-4 text-accent" aria-hidden />}
                        </Dropdown.Item>
                      );
                    })}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            </div>
          </nav>
          <Tooltip>
            <Button
              variant="ghost"
              isIconOnly
              className="min-h-10 min-w-10"
              aria-label="Réglages"
              onPress={() => setSettingsOpen(true)}
            >
              <Settings aria-hidden />
            </Button>
            <Tooltip.Content>Réglages</Tooltip.Content>
          </Tooltip>
          <Tooltip>
            <Button
              variant="ghost"
              isIconOnly
              className="min-h-10 min-w-10"
              aria-label={isDark ? 'Passer en thème clair' : 'Passer en thème sombre'}
              onPress={() => setTheme(isDark ? 'light' : 'dark')}
            >
              {isDark ? <Sun aria-hidden /> : <Moon aria-hidden />}
            </Button>
            <Tooltip.Content>
              {isDark ? 'Passer en thème clair' : 'Passer en thème sombre'}
            </Tooltip.Content>
          </Tooltip>
        </div>
      </div>
      {settingsOpen && (
        <SettingsDialog settings={settings} onClose={() => setSettingsOpen(false)} />
      )}
    </header>
  );
}
