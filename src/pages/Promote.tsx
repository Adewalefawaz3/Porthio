import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Empty, Icon, Spinner, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { rpc } from "../lib/supabase";
import { dateTime, naira } from "../lib/util";

type S = { event_id: string; title: string; starts_at: string; tickets: number; paid_kobo: number };

/** Promoter hub: your code, how it works, and what your links have brought in. */
export default function Promote() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<S[] | null>(null);
  useEffect(() => { rpc<S[]>("my_promoter_stats").then(setRows).catch(() => setRows([])); }, []);
  const total = (rows || []).reduce((n, r) => n + r.tickets, 0);
  const [refs, setRefs] = useState<{ total: number; month: number; recent: { name: string; school: string | null; at: string }[] } | null>(null);
  const [board, setBoard] = useState<{ name: string; username: string | null; avatar_path: string | null; signups: number; is_me: boolean }[]>([]);
  useEffect(() => {
    rpc("my_referrals").then(setRefs).catch(() => {});
    rpc<any[]>("ambassador_board", { _school: profile?.school || null }).then(setBoard).catch(() => {});
  }, [profile?.school]);
  const invite = `${location.origin}/?ref=${profile?.promo_code || ""}`;
  const code = profile?.promo_code || "";
  return (
    <Shell>
      <PageHead title="Promoter hub" back="/me" />
      <div className="page narrow stack">
        <div className="promo-hero">
          <small className="eyebrow">Your promoter code</small>
          <div className="promo-code">{code || "…"}</div>
          <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(code); toast("Code copied"); }}><Icon name="copy" size={16} /> Copy code</button>
          <div className="promo-stats"><span><b>{total}</b><small>tickets via you</small></span><span><b>{rows?.length ?? 0}</b><small>events promoted</small></span></div>
        </div>
        <div className="card stack">
          <div className="row between"><strong>Campus ambassador</strong><span className="pill accent">{refs?.month ?? 0} this month</span></div>
          <p className="muted small" style={{ margin: 0 }}>Invite your coursemates and hall mates. Everyone who signs up with your link counts for you{profile?.school ? ` on the ${profile.school} leaderboard` : ""}.</p>
          <div className="code-box">{invite}</div>
          <div className="row gap wrap">
            <a className="btn primary sm" href={`https://wa.me/?text=${encodeURIComponent(`Join me on Porthio: class group chats, past questions and campus events in one place. No phone number needed. ${invite}`)}`} target="_blank" rel="noreferrer"><Icon name="share" size={16} /> Send on WhatsApp</a>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(invite); toast("Invite link copied"); }}><Icon name="copy" size={16} /> Copy link</button>
          </div>
          <div className="promo-stats"><span><b>{refs?.total ?? 0}</b><small>people joined via you</small></span><span><b>{refs?.month ?? 0}</b><small>in the last 30 days</small></span></div>
          {board.length > 0 && <>
            <small className="menu-label">Top ambassadors{profile?.school ? ` at ${profile.school}` : ""} · last 30 days</small>
            <ol className="board">{board.map((b, i) => <li key={i} className={b.is_me ? "me" : ""}><b>{i + 1}</b><span className="grow ellipsis">{b.is_me ? "You" : b.name}{b.username && !b.is_me ? ` · @${b.username}` : ""}</span><strong>{b.signups}</strong></li>)}</ol>
          </>}
        </div>
        <div className="menu">
          <small className="menu-label">How it works</small>
          <div className="menu-row"><span className="tile t-orange"><Icon name="share" size={18} /></span><span className="grow"><strong>Share any event</strong><small className="muted">Tap Share on an event page. Your code is added to the link automatically.</small></span></div>
          <div className="menu-row"><span className="tile t-blue"><Icon name="users" size={18} /></span><span className="grow"><strong>Friends get tickets</strong><small className="muted">Every ticket from your link is credited to you, even if they sign up first.</small></span></div>
          <div className="menu-row"><span className="tile t-green"><Icon name="sparkle" size={18} /></span><span className="grow"><strong>Organisers see the leaderboard</strong><small className="muted">Top promoters can be rewarded with free entry, VIP or cash by the organiser.</small></span></div>
        </div>
        <h2 className="sec">Your results</h2>
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty title="Nothing yet" text="Share an event to start." action={<Link className="btn primary" to="/events">Find events to share</Link>} /> : (
          <ul className="list">{rows.map((r) => (
            <li key={r.event_id}><Link to={`/e/${r.event_id}`} className="list-row">
              <span className="grow"><strong>{r.title}</strong><small className="muted">{dateTime(r.starts_at)}</small></span>
              <span className="promo-count"><b>{r.tickets}</b><small>{Number(r.paid_kobo) ? naira(Number(r.paid_kobo)) : "tickets"}</small></span>
            </Link></li>
          ))}</ul>
        )}
      </div>
    </Shell>
  );
}
