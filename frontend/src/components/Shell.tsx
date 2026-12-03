import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Activity, BarChart3, BookOpen, Database, Map, Menu, Moon, Sun, Waves, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

const links = [
  { to: '/', label: 'Map', icon: Map, end: true },
  { to: '/overview', label: 'Overview', icon: Activity },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/data', label: 'Data library', icon: Database },
  { to: '/methods', label: 'Methods', icon: BookOpen }
];

export default function Shell() {
  const { theme, toggleTheme } = useWorkspace();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isMap = location.pathname === '/' || location.pathname === '/explore';

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileOpen(false);
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, []);

  return <div className={`fs-shell ${isMap ? 'fs-shell--map' : ''}`}>
    <header className="fs-header">
      <NavLink to="/" className="fs-brand" aria-label="FloodScope Nepal, map home">
        <span className="fs-brand-mark"><Waves size={23} strokeWidth={2}/></span>
        <span className="fs-brand-copy"><strong>FloodScope</strong><small>NEPAL</small></span>
      </NavLink>
      <nav id="mobile-nav" className={`fs-nav ${mobileOpen ? 'fs-nav--open' : ''}`} aria-label="Primary">
        {links.map(({ to, label, icon: Icon, end }) =>
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `fs-nav-link ${isActive || (to === '/' && location.pathname === '/explore') ? 'is-active' : ''}`}>
            <Icon size={16} strokeWidth={1.8}/><span>{label}</span>
          </NavLink>
        )}
      </nav>
      <div className="fs-header-actions">
        <button type="button" className="fs-header-icon fs-theme-toggle"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-pressed={theme === 'dark'}
          onClick={toggleTheme}>{theme === 'dark' ? <Sun size={19}/> : <Moon size={19}/>}</button>
        <button type="button" className="fs-header-icon fs-menu-toggle"
          aria-expanded={mobileOpen} aria-controls="mobile-nav"
          aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
          onClick={() => setMobileOpen(value => !value)}>
          {mobileOpen ? <X size={20}/> : <Menu size={20}/>}
        </button>
      </div>
    </header>
    {mobileOpen && <button className="fs-mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)}/>}
    <main className={`fs-main ${isMap ? 'fs-main--map' : 'fs-main--page'}`}><Outlet/></main>
  </div>;
}
