import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowUpRight, BarChart3, BookOpen, Database, Github,
  Globe2, LayoutDashboard, Map, Menu, MountainSnow, X
} from 'lucide-react';
import { useEffect, useState } from 'react';

const routes = [
  { to: '/', label: 'Map workspace', icon: Map, end: true },
  { to: '/overview', label: 'Event overview', icon: LayoutDashboard },
  { to: '/analytics', label: 'Spatial analytics', icon: BarChart3 },
  { to: '/data', label: 'Data library', icon: Database },
  { to: '/methods', label: 'Methodology', icon: BookOpen }
];
const names: Record<string, string> = {
  '/': 'Map workspace', '/explore': 'Map workspace',
  '/overview': 'Event overview', '/analytics': 'Spatial analytics',
  '/data': 'Data library', '/methods': 'Methodology'
};

export default function Shell() {
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  const isMap = location.pathname === '/' || location.pathname === '/explore';
  useEffect(() => { setMenu(false); }, [location.pathname]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  return <div className={`app-shell portal-shell ${isMap ? 'portal-shell--map' : ''}`}>
    <aside className={`sidebar portal-sidebar ${menu ? 'open' : ''}`} aria-label="Main navigation">
      <div className="brand portal-brand">
        <div className="brand-symbol"><MountainSnow size={23} strokeWidth={1.7} /></div>
        <div className="brand-wordmark"><strong>FloodScope<span>.</span></strong><small>NEPAL / GEOSPATIAL INTELLIGENCE</small></div>
        <button className="mobile-close icon-button" onClick={() => setMenu(false)} aria-label="Close navigation"><X size={19} /></button>
      </div>
      <div className="sidebar-section-title">NAVIGATION</div>
      <nav aria-label="Primary">
        {routes.map(({ to, label, icon: Icon, end }) =>
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item ${isActive || (to === '/' && location.pathname === '/explore') ? 'active' : ''}`}>
            <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
          </NavLink>
        )}
      </nav>
      <div className="portal-sidebar-event">
        <span className="sidebar-section-title">EVENT COLLECTION</span>
        <div className="event-panel">
          <span className="event-dot" />
          <div><span className="event-label">HISTORICAL · 2026</span><strong>Bhotekoshi–Trishuli</strong><span className="event-date">Rasuwa &amp; Nuwakot, Nepal</span></div>
        </div>
      </div>
      <div className="sidebar-bottom">
        <div className="portal-evidence"><Globe2 size={15} /><span>Research prototype<br />Not an operational alert system</span></div>
        <a className="side-github" href="https://github.com/AarogyaPandey/disaster_response_dashboard"
          target="_blank" rel="noreferrer"><Github size={16} /> GitHub repository <ArrowUpRight size={14} /></a>
      </div>
    </aside>
    {menu && <button className="mobile-shade" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <div className="main-wrap portal-main">
      <header className="topbar portal-topbar">
        <div className="topbar-left">
          <button className="mobile-menu icon-button" aria-label="Open navigation" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={20} /></button>
          <span className="portal-breadcrumb">FLOODSCOPE</span><span className="topbar-slash">/</span><strong>{names[location.pathname] || 'Workspace'}</strong>
        </div>
        <div className="topbar-right">
          <span className="environment-tag"><span /> RESEARCH PREVIEW</span>
          <span className="portal-top-date">26 AUG 2026 · NEPAL</span>
          <a className="icon-button portal-github" href="https://github.com/AarogyaPandey/disaster_response_dashboard"
            aria-label="GitHub repository" target="_blank" rel="noreferrer"><Github size={18} /></a>
        </div>
      </header>
      <main id="main-content" className={`content portal-content ${isMap ? 'portal-content--map' : ''}`}>
        <Outlet />
      </main>
      {!isMap && <footer className="footer"><span>FloodScope Nepal · Spatial research prototype</span><span>Observed impact ≠ verified damage · Not an emergency warning system</span></footer>}
    </div>
  </div>;
}
