import { Info, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
export function PageHeader({eyebrow,title,subtitle,action}:{eyebrow:string;title:string;subtitle:string;action?:ReactNode}){return <div className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action&&<div className="page-header-action">{action}</div>}</div>}
export function Metric({label,value,note,icon}:{label:string;value:string;note:string;icon?:ReactNode}){return <div className="metric-card"><div className="metric-top"><span>{label}</span>{icon}</div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>}
export function SectionHead({title,subtitle,link}:{title:string;subtitle?:string;link?:{label:string;to:string}}){return <div className="section-head"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{link&&<a href={link.to} className="section-link">{link.label}<ArrowUpRight size={15}/></a>}</div>}
export function Notice({children}:{children:ReactNode}){return <div className="notice"><Info size={17}/><div>{children}</div></div>}
