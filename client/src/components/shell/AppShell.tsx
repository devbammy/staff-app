import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Command } from 'cmdk';
import {
  KeyRound,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  MoreHorizontal,
  Search,
  ShieldCheck,
  SunMedium,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { TWO_FACTOR_SETUP_EVENT } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/misc';
import { NotificationBell } from '@/features/comms/NotificationBell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { isEmployee, useSession, useSignOut } from '@/features/auth/session';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '@/lib/theme';
import type { Session } from '@/lib/types';
import { allItems, navFor, type NavItem } from './nav';
import { Brand } from './Brand';

const roleLabel = (s: Session) =>
  s.user.adminRole === 'super_admin'
    ? 'Super admin'
    : s.user.adminRole === 'hr_admin'
      ? 'HR'
      : s.user.adminRole === 'finance'
        ? 'Finance'
        : s.isTeamLead
          ? 'Team lead'
          : s.user.role === 'siwes'
            ? 'SIWES'
            : 'Staff';

const NavItemLink = ({ item, onClick }: { item: NavItem; onClick?: () => void }) => (
  <NavLink
    to={item.to}
    end={item.end}
    onClick={onClick}
    className={({ isActive }) =>
      cn(
        'relative flex h-9 items-center gap-3 rounded-control px-3 text-sm text-ink/75 transition-colors hover:bg-ink/5 hover:text-ink',
        isActive &&
          'bg-surface font-[560] text-ink before:absolute before:inset-y-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-adire',
      )
    }
  >
    <item.icon className="size-4 shrink-0" aria-hidden />
    {item.label}
  </NavLink>
);

const NavList = ({
  session,
  onNavigate,
}: {
  session: Session;
  onNavigate?: () => void;
}) => (
  <nav aria-label="Main" className="flex flex-col gap-6">
    {navFor(session).map((group) => (
      <div key={group.label} className="flex flex-col gap-0.5">
        <p className="px-3 pb-1 text-xs text-muted">{group.label}</p>
        {group.items.map((item) => (
          <NavItemLink key={item.to} item={item} onClick={onNavigate} />
        ))}
      </div>
    ))}
  </nav>
);

const ThemeIcon = { system: Monitor, light: SunMedium, dark: Moon };

const UserMenu = ({ session }: { session: Session }) => {
  const signOut = useSignOut();
  const navigate = useNavigate();
  const [theme, setTheme] = useState<ThemeChoice>(getThemeChoice());
  const pickTheme = (t: ThemeChoice) => {
    setThemeChoice(t);
    setTheme(t);
  };

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          className="flex items-center gap-2.5 rounded-control p-1.5 text-left hover:bg-ink/5"
          aria-label="Account menu"
        >
          <Avatar
            name={session?.user?.name}
            photo={{ id: session?.user?._id, version: session.user.photoVersion }}
          />
          <span className="hidden min-w-0 flex-col leading-tight lg:flex">
            <span className="truncate text-sm font-[560]">{session.user.name}</span>
            <span className="truncate text-xs text-muted">{roleLabel(session)}</span>
          </span>
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-56 rounded-surface border border-line bg-surface p-1.5 shadow-float"
        >
          <div className="px-2.5 py-2">
            <p className="text-sm font-[560]">{session.user.name}</p>
            <p className="text-xs text-muted">{session.user.email}</p>
          </div>
          <Menu.Separator className="my-1 h-px bg-line" />
          {isEmployee(session) ? (
            <Menu.Item
              onSelect={() => navigate('/staff/profile')}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-ink/5"
            >
              <UserRound className="size-4" aria-hidden />
              Your profile
            </Menu.Item>
          ) : null}
          <Menu.Item
            onSelect={() => navigate('/change-password')}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-ink/5"
          >
            <KeyRound className="size-4" aria-hidden />
            Change password
          </Menu.Item>
          <Menu.Item
            onSelect={() => navigate('/security')}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-ink/5"
          >
            <ShieldCheck className="size-4" aria-hidden />
            Sign-in security
          </Menu.Item>
          <Menu.Separator className="my-1 h-px bg-line" />
          <p className="px-2.5 pb-1 pt-1.5 text-xs text-muted">Appearance</p>
          {(['light', 'dark', 'system'] as const).map((t) => {
            const Icon = ThemeIcon[t];
            return (
              <Menu.Item
                key={t}
                onSelect={(e) => {
                  e.preventDefault();
                  pickTheme(t);
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-ink/5',
                  theme === t && 'font-[560] text-adire',
                )}
              >
                <Icon className="size-4" aria-hidden />
                {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
              </Menu.Item>
            );
          })}
          <Menu.Separator className="my-1 h-px bg-line" />
          <Menu.Item
            onSelect={() =>
              signOut.mutate(undefined, {
                onSuccess: () => {
                  toast.success('Signed out');
                  navigate('/login', { replace: true });
                },
              })
            }
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-ink/5"
          >
            <LogOut className="size-4" aria-hidden />
            Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
};

const CommandPalette = ({
  session,
  open,
  onOpenChange,
}: {
  session: Session;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const navigate = useNavigate();
  const groups = navFor(session);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Go to" className="sm:top-[20%] sm:translate-y-0">
        <Command label="Go to a page" className="flex flex-col gap-2">
          <Command.Input
            autoFocus
            placeholder="Search pages"
            className="h-10 w-full rounded-control border border-line bg-surface px-3 outline-none focus:border-adire"
          />
          <Command.List className="max-h-[50vh] overflow-y-auto">
            <Command.Empty className="px-3 py-6 text-sm text-muted">
              No matching page.
            </Command.Empty>
            {groups.map((g) => (
              <Command.Group
                key={g.label}
                heading={g.label}
                className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted"
              >
                {g.items.map((item) => (
                  <Command.Item
                    key={item.to}
                    value={`${item.label} ${g.label}`}
                    keywords={item.keywords}
                    onSelect={() => {
                      onOpenChange(false);
                      navigate(item.to);
                    }}
                    className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[selected=true]:bg-adire-soft data-[selected=true]:text-adire"
                  >
                    <item.icon className="size-4" aria-hidden />
                    {item.label}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
};

/** App frame: rail + top bar on desktop; top bar + tab bar on phones. */
export const AppShell = () => {
  const { data: session } = useSession();
  const location = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const goTo = useNavigate();

  // An admin page refused us until two-step sign-in is on [Phase 4]
  useEffect(() => {
    const onRequired = () => goTo('/security?required=1');
    window.addEventListener(TWO_FACTOR_SETUP_EVENT, onRequired);
    return () => window.removeEventListener(TWO_FACTOR_SETUP_EVENT, onRequired);
  }, [goTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setMoreOpen(false), [location.pathname]);

  if (!session) return null;
  const tabs = allItems(session).filter((i) => i.tab);
  const hasTabs = tabs.length > 0;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r border-line px-5 pb-6 pt-5 lg:flex">
        <div className="flex items-center gap-2.5 px-1">
          <Brand />
        </div>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="flex h-9 items-center gap-2 rounded-control border border-line bg-surface px-3 text-sm text-muted hover:text-ink"
        >
          <Search className="size-4" aria-hidden />
          Go to
          <kbd className="ml-auto rounded border border-line px-1.5 text-[11px]">
            Ctrl K
          </kbd>
        </button>
        <NavList session={session} />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-paper/90 px-4 backdrop-blur lg:justify-end lg:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            {!hasTabs ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open menu"
                onClick={() => setMoreOpen(true)}
              >
                <MenuIcon />
              </Button>
            ) : null}
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-1 lg:ml-0">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Search pages"
              className="lg:hidden"
              onClick={() => setPaletteOpen(true)}
            >
              <Search />
            </Button>
            <NotificationBell />
            <UserMenu session={session} />
          </div>
        </header>

        <main
          id="main"
          // Focus target for the skip link
          tabIndex={-1}
          className={cn(
            'mx-auto w-full outline-none max-w-6xl flex-1 px-4 py-6 lg:px-8 lg:py-8',
            hasTabs && 'pb-28 lg:pb-8',
          )}
        >
          <Outlet />
        </main>
      </div>

      {/* Phone tab bar (employees) */}
      {hasTabs ? (
        <nav
          aria-label="Quick"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {tabs.slice(0, 4).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-muted',
                  isActive && 'font-[560] text-adire',
                )
              }
            >
              <item.icon className="size-5" aria-hidden />
              {item.label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-muted"
          >
            <MoreHorizontal className="size-5" aria-hidden />
            More
          </button>
        </nav>
      ) : null}

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent title="Menu">
          <NavList session={session} onNavigate={() => setMoreOpen(false)} />
        </DialogContent>
      </Dialog>

      <CommandPalette
        session={session}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
      />
    </div>
  );
};
