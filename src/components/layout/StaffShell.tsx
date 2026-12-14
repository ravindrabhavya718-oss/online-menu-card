import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChefHat, ClipboardList, CreditCard, LayoutDashboard, LogOut } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import type { StaffRole } from '../../types/domain';

interface NavLinkDef {
  to: string;
  label: string;
  roles: StaffRole[];
  icon: typeof LayoutDashboard;
}

const NAV_LINKS: NavLinkDef[] = [
  { to: '/admin', label: 'Admin Suite', roles: ['owner', 'manager'], icon: LayoutDashboard },
  { to: '/pos', label: 'Cashier / POS', roles: ['owner', 'manager', 'cashier'], icon: CreditCard },
  { to: '/kitchen', label: 'Kitchen KDS', roles: ['owner', 'manager', 'kitchen'], icon: ChefHat },
  { to: '/waiter', label: 'Waiter Floor', roles: ['owner', 'manager', 'waiter'], icon: ClipboardList },
];

export function StaffShell({ title, children }: { title: string; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const location = useLocation();

  const visibleLinks = NAV_LINKS.filter((l) => profile && l.roles.includes(profile.role_code));

  return (
    <div className="min-h-svh bg-[#FAF7F2] text-[#141416]">
      <header className="no-print sticky top-0 z-30 border-b border-[#C9A45C]/30 bg-[#141416] px-4 py-3 text-[#FAF7F2]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <BrandLogo compact theme="dark" />
            <div className="hidden border-l border-[#C9A45C]/30 pl-4 sm:block">
              <p className="text-xs font-semibold tracking-wider text-[#E6C98B] uppercase">{title}</p>
              <p className="text-[11px] text-[#D7D0C4]">
                {profile?.full_name} · <span className="uppercase">{profile?.role_code}</span>
              </p>
            </div>
          </div>

          <nav aria-label="Staff navigation" className="flex flex-wrap items-center gap-2">
            {visibleLinks.map((link) => {
              const Icon = link.icon;
              const active = location.pathname.startsWith(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#C9A45C] text-[#141416]'
                      : 'border border-[#C9A45C]/25 bg-[#1D1D21] text-[#FAF7F2] hover:border-[#C9A45C]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {link.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => signOut()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
