import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';

import { getBusinessId } from '../lib/auth';
import { isStaffLoggedIn } from '../lib/staffSession';

const DEVELOPMENT_MODE = false;

const NAV_LINKS = [
  { label: 'Dashboard', to: '/owner/dashboard' },
  { label: 'Products', to: '/owner/products' },
  { label: 'Stock In', to: '/owner/stock-in' },
  { label: 'Stock Count', to: '/owner/stock-count' },
  { label: 'Staff', to: '/owner/staff' },
  { label: 'Expenses', to: '/owner/expenses' },
  { label: 'Analytics', to: '/owner/analytics' },
  { label: 'AI Advisor', to: '/owner/ai-advisor' },
  { label: 'Settings', to: '/owner/settings' },
];

function NavLinks({
  onNavigate,
  className = '',
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <>
      {NAV_LINKS.map((x) => (
        <Link
          key={x.to}
          to={x.to}
          onClick={onNavigate}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm text-gray-400 hover:text-white hover:bg-gray-800 transition ${className}`}
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gray-600" />
          <span>{x.label}</span>
        </Link>
      ))}
    </>
  );
}

export function OwnerLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const businessId = getBusinessId();
  const staffLoggedIn = isStaffLoggedIn();

  useEffect(() => {
    if (!DEVELOPMENT_MODE) {
      if (!businessId) {
        navigate('/owner/login', { replace: true });
        return;
      }
      if (staffLoggedIn) {
        navigate('/staff/sales', { replace: true });
      }
    }
  }, [navigate, businessId, staffLoggedIn]);

  if (!DEVELOPMENT_MODE && (!businessId || staffLoggedIn)) {
    return null;
  }

  return (
    <div className="flex min-h-screen flex-col bg-gray-950 text-white md:flex-row">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-gray-800 bg-gray-900 px-4 py-3 md:hidden">
        <Link to="/owner/dashboard" className="text-lg font-black text-blue-400">
          OpsIQ
        </Link>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-800 text-white"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
        >
          {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </header>

      {/* Mobile dropdown nav */}
      {menuOpen ? (
        <nav className="border-b border-gray-800 bg-gray-900 md:hidden">
          <NavLinks onNavigate={() => setMenuOpen(false)} />
        </nav>
      ) : null}

      {/* Desktop sidebar */}
      <aside className="hidden w-48 shrink-0 flex-col border-r border-gray-800 bg-gray-900 md:flex md:min-h-screen">
        <div className="p-4 text-xl font-black text-blue-400">OpsIQ</div>
        <nav className="mt-4 flex-1">
          <NavLinks />
        </nav>
      </aside>

      <main className="flex-1 min-w-0 p-4 md:p-6">{children}</main>
    </div>
  );
}
