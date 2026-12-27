import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Activity, BarChart3, MessageCircle, Shield, Sparkles, Swords, Target, Trophy, User, WifiOff, LogOut } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { ConnectionBadge, SimBadge } from '@/components/match/primitives';
import { PredictionResultToast } from '@/components/panels/PredictionPanel';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/store/auth';
import { useMatch } from '@/store/match';
import { useOnline } from '@/lib/useOnline';
import { timeAgo, cn } from '@/lib/utils';

const NAV = [
  { to: '/app', label: 'Live', icon: Activity, end: true },
  { to: '/app/scorecard', label: 'Scorecard', icon: BarChart3 },
  { to: '/app/predict', label: 'Predict', icon: Target },
  { to: '/app/leaderboard', label: 'Ranks', icon: Trophy },
  { to: '/app/chat', label: 'Chat', icon: MessageCircle },
  { to: '/app/ask', label: 'Ask AI', icon: Sparkles },
];

export function AppShell() {
  const user = useAuth((s) => s.user);
  const doLogout = useAuth((s) => s.logout);
  const nav = useNavigate();
  const qc = useQueryClient();
  const logout = () => { doLogout(); qc.clear(); nav('/'); };
  const online = useOnline();
  const last = useMatch((s) => s.lastUpdate);
  const loc = useLocation();
  const items = user?.role === 'ADMIN' ? [...NAV, { to: '/app/admin', label: 'Admin', icon: Shield }] : NAV;
  const mobileItems = items.filter((i) => ['Live', 'Predict', 'Ranks', 'Chat', 'Ask AI'].includes(i.label));

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-lime focus:px-4 focus:py-2 focus:font-bold focus:text-ink-950">Skip to content</a>
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-white/8 bg-ink-900/60 p-5 backdrop-blur lg:flex">
        <Link to="/" aria-label="CricFlux home"><Logo /></Link>
        <nav className="mt-8 flex flex-1 flex-col gap-1" aria-label="Main">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn('relative flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold transition-colors', isActive ? 'text-lime' : 'text-slate-400 hover:bg-white/5 hover:text-white')}>
              {({ isActive }) => (<>
                {isActive && <motion.span layoutId="rail-active" className="absolute inset-0 rounded-xl border border-lime/25 bg-lime/10" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                <n.icon className="relative h-5 w-5" aria-hidden /><span className="relative">{n.label}</span>
              </>)}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-3 border-t border-white/8 pt-4">
          {user ? (
            <>
              <Link to="/app/profile" className="flex items-center gap-3 rounded-xl p-2 hover:bg-white/5">
                <span className="grid h-9 w-9 place-items-center rounded-full font-display text-sm font-bold text-ink-950" style={{ background: user.avatarColor }}>{user.name.slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0"><span className="block truncate text-sm font-semibold text-white">{user.name}</span><span className="block text-[11px] uppercase tracking-wider text-slate-500">{user.role}</span></span>
              </Link>
              <Button variant="ghost" size="sm" className="w-full justify-start" onClick={logout}><LogOut className="h-4 w-4" aria-hidden /> Log out</Button>
            </>
          ) : (
            <div className="grid gap-2"><Link to="/login"><Button className="w-full" size="sm">Log in</Button></Link><Link to="/signup"><Button className="w-full" size="sm" variant="secondary">Sign up</Button></Link></div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-white/8 bg-ink-950/80 px-4 py-3 backdrop-blur-xl lg:px-8">
          <Link to="/" className="lg:hidden" aria-label="CricFlux home"><Logo compact /></Link>
          <div className="flex min-w-0 items-center gap-2"><Swords className="hidden h-4 w-4 text-slate-500 sm:block" aria-hidden /><span className="truncate font-display text-lg font-bold uppercase tracking-wide text-white">India vs Australia</span><SimBadge className="hidden sm:inline-flex" /></div>
          <div className="ml-auto flex items-center gap-2">
            {last && <span className="hidden text-xs text-slate-500 md:inline">Updated {timeAgo(last)}</span>}
            <ConnectionBadge />
            {user ? <Link to="/app/profile" className="lg:hidden" aria-label="Profile"><User className="h-5 w-5 text-slate-300" /></Link> : <Link to="/login" className="lg:hidden"><Button size="sm">Log in</Button></Link>}
          </div>
        </header>
        {!online && <div role="alert" className="flex items-center justify-center gap-2 bg-gold/15 px-4 py-2 text-sm font-semibold text-gold"><WifiOff className="h-4 w-4" aria-hidden /> You're offline. Showing the last scorecard we saw; we'll catch up automatically when you reconnect.</div>}
        <main id="main" className="flex-1 px-4 pb-28 pt-5 lg:px-8 lg:pb-10" tabIndex={-1}>
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mx-auto w-full max-w-7xl">
            <Outlet />
          </motion.div>
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-ink-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Main">
        <ul className="mx-auto flex max-w-lg">
          {mobileItems.map((n) => (
            <li key={n.to} className="flex-1">
              <NavLink to={n.to} end={n.end} className={({ isActive }) => cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold', isActive ? 'text-lime' : 'text-slate-400')}>
                <n.icon className="h-5 w-5" aria-hidden />{n.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <PredictionResultToast />
    </div>
  );
}
