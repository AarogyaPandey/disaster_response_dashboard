import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Activity, ArrowUpRight, BarChart3, BookOpen, Database, Github, Layers3, Map, Menu, MountainSnow, PanelLeftClose, X } from 'lucide-react';
import { useState } from 'react';
const routes = [
 {to:'/', label:'Overview',icon:Activity},
 {to:'/explore',label:'Map explorer',icon:Map},
 {to:'/analytics',label:'Spatial analytics',icon:BarChart3},
 {to:'/data',label:'Data library',icon:Database},
 {to:'/methods',label:'Methodology',icon:BookOpen}
];
const names: Record<string,string> = {'/':'Overview','/explore':'Map explorer','/analytics':'Spatial analytics','/data':'Data library','/methods':'Methodology'};
export default function Shell(){ const [menu,setMenu]=useState(false);const location=useLocation();return <div className="app-shell">
 <aside className={`sidebar ${menu?'open':''}`}><div className="brand"><div className="brand-symbol"><MountainSnow size={23} strokeWidth={1.9}/></div><div><strong>FloodScope<span>.</span></strong><small>NEPAL · SPATIAL INTELLIGENCE</small></div><button className="mobile-close icon-button" onClick={()=>setMenu(false)} aria-label="Close menu"><X size={19}/></button></div>
 <div className="sidebar-section-title">WORKSPACE</div><nav aria-label="Primary navigation">{routes.map(r=><NavLink key={r.to} to={r.to} end={r.to==='/'} onClick={()=>setMenu(false)} className={({isActive})=>`nav-item ${isActive?'active':''}`}><r.icon size={18} strokeWidth={1.8}/><span>{r.label}</span></NavLink>)}</nav>
 <div className="sidebar-section-title sidebar-group">RESEARCH</div><div className="event-panel"><span className="event-dot"/><div><span className="event-label">ACTIVE EVENT</span><strong>Bhotekoshi–Trishuli</strong><span className="event-date">26 Aug 2026 · Nepal</span></div></div>
 <div className="sidebar-bottom"><div className="side-tip"><Layers3 size={17}/><div><strong>Evidence before inference</strong><p>All indicators are tied to validated source layers and observed coverage.</p></div></div><a className="side-github" href="https://github.com/AarogyaPandey/disaster_response_dashboard" target="_blank" rel="noreferrer"><Github size={16}/> Project repository <ArrowUpRight size={15}/></a></div></aside>
 {menu&&<button className="mobile-shade" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
 <div className="main-wrap"><header className="topbar"><div className="topbar-left"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={()=>setMenu(true)}><Menu size={20}/></button><PanelLeftClose size={17} className="topbar-desktop-icon"/><span className="topbar-divider"/><span>Workspace</span><span className="topbar-slash">/</span><strong>{names[location.pathname]||'FloodScope'}</strong></div><div className="topbar-right"><span className="environment-tag"><span/> RESEARCH PREVIEW</span><a href="https://github.com/AarogyaPandey/disaster_response_dashboard" aria-label="GitHub repository" target="_blank" rel="noreferrer" className="icon-button"><Github size={19}/></a></div></header><main className="content"><Outlet/></main><footer className="footer"><span>FloodScope Nepal · Research prototype · 2026</span><span>Observed impact ≠ verified damage · Not an emergency warning system</span></footer></div>
 </div>}
