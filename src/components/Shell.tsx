import { useState } from "react";
import { Link, NavLink, Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { Brand, Icon, Sheet, Spinner } from "./ui";
import { useAuth } from "../lib/auth";

const NAV = [
  { to: "/chats", label: "Chats", icon: "chat" },
  { to: "/events", label: "Events", icon: "calendar" },
  { to: "/tickets", label: "Tickets", icon: "ticket" },
  { to: "/me", label: "Me", icon: "user" },
];

function CreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = [
    { to: "/chats/new", icon: "users", title: "New group", text: "Start a group and share one invite link", tone: "t-orange" },
    { to: "/join", icon: "link", title: "Join a group", text: "Paste a link or type a 6-8 letter code", tone: "t-blue" },
    { to: "/events/new", icon: "ticket", title: "Create an event", text: "Event page with free or paid tickets", tone: "t-pink" },
  ];
  return (
    <Sheet open={open} title="Create" onClose={onClose}>
      <div className="stack">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className="menu-row big" onClick={onClose}>
            <span className={"tile " + i.tone}><Icon name={i.icon} size={20} /></span>
            <span className="grow"><strong>{i.title}</strong><small className="muted">{i.text}</small></span>
            <Icon name="chevron" size={18} />
          </Link>
        ))}
      </div>
    </Sheet>
  );
}

export function Shell({ children, hideNav }: { children: ReactNode; hideNav?: boolean }) {
  const { session } = useAuth();
  const [create, setCreate] = useState(false);
  return (
    <div className={"shell" + (hideNav ? " no-nav" : "")}>
      {session && (
        <nav className="sidebar" aria-label="Main">
          <Link to="/chats" className="brand"><Brand size={34} /></Link>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className="side-link"><Icon name={n.icon} /> {n.label}</NavLink>
          ))}
          <button className="btn primary block side-create" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Create</button>
        </nav>
      )}
      <main className="main">{children}</main>
      {session && !hideNav && (
        <nav className="bottom-nav" aria-label="Main">
          {NAV.slice(0, 2).map((n) => (
            <NavLink key={n.to} to={n.to}><Icon name={n.icon} size={22} /><span>{n.label}</span></NavLink>
          ))}
          <button className="nav-create" onClick={() => setCreate(true)} aria-label="Create"><Icon name="plus" size={24} /></button>
          {NAV.slice(2).map((n) => (
            <NavLink key={n.to} to={n.to}><Icon name={n.icon} size={22} /><span>{n.label}</span></NavLink>
          ))}
        </nav>
      )}
      {session && <CreateSheet open={create} onClose={() => setCreate(false)} />}
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export function PageHead({ title, back, action }: { title: ReactNode; back?: string | (() => void); action?: ReactNode }) {
  return (
    <header className="page-head">
      {back && (typeof back === "string"
        ? <NavLink to={back} className="icon-btn" aria-label="Back"><Icon name="back" /></NavLink>
        : <button className="icon-btn" onClick={back} aria-label="Back"><Icon name="back" /></button>)}
      <h1>{title}</h1>
      <div className="head-action">{action}</div>
    </header>
  );
}
