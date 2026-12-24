import { useEffect, useState } from "react";
import { usePageMeta } from "../lib/seo";
import { Link, useParams, useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import EventCover from "../components/EventCover";
import { Avatar, Empty, Icon, Spinner, toast } from "../components/ui";
import { errText, rpc } from "../lib/supabase";
import { linkList, type Links } from "../lib/links";
import { shareOrCopy } from "../lib/util";
import { useAuth } from "../lib/auth";
import { openDm } from "../lib/dm";
import { Verified } from "../components/Verified";

type PublicProfile = {
  id: string; display_name: string; username: string; avatar_path: string | null; bio: string | null; school: string | null;
  links: Links; joined: string; verified?: boolean; department?: string | null; level?: string | null; is_me: boolean | null; shared_groups: number; hosted_count: number;
  events: { id: string; title: string; starts_at: string; poster_path: string | null; venue: string | null; category: string | null }[];
  past_events?: { id: string; title: string; starts_at: string; poster_path: string | null; venue: string | null; category: string | null; attendees: number }[];
};
const pastWhen = (iso: string) => new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

const when = (iso: string) => new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const joinedLabel = (iso: string) => "Joined " + new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric" }).format(new Date(iso));

/** Public profile: porthio.com/u/username */
export default function Profile() {
  const { username = "" } = useParams();
  const { session } = useAuth();
  const nav = useNavigate();
  const back = session ? "/chats" : "/";
  const [p, setP] = useState<PublicProfile | null | undefined>(undefined);
  usePageMeta(p ? `${p.display_name} (@${p.username})` : null, p?.bio || null);
  useEffect(() => {
    setP(undefined);
    rpc<PublicProfile | null>("public_profile", { _username: username }).then((r) => setP(r || null)).catch((e) => { toast(errText(e), "err"); setP(null); });
  }, [username]);

  if (p === undefined) return <Shell><PageHead title="Profile" back={back} /><div className="page narrow"><Spinner /></div></Shell>;
  if (p === null) return (
    <Shell><PageHead title="Profile" back={back} />
      <div className="page narrow"><Empty title="Profile not found" text={`There's no one called @${username} on Porthio. Check the spelling, or the account may have been deleted.`} action={<Link className="btn" to="/explore">Explore Porthio</Link>} /></div>
    </Shell>
  );

  const links = linkList(p.links);
  const share = async () => { if ((await shareOrCopy(`${p.display_name} on Porthio`, `${location.origin}/u/${p.username}`)) === "copied") toast("Profile link copied"); };
  return (
    <Shell>
      <PageHead title={"@" + p.username} back={back} action={<button className="icon-btn" aria-label="Share profile" onClick={share}><Icon name="share" /></button>} />
      <div className="page narrow stack">
        <section className="pp-head">
          <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size={96} />
          <h1 className="pp-name">{p.display_name} {p.verified && <Verified size={20} />}</h1>
          <span className="pc-handle">@{p.username}</span>
          {p.bio && <p className="pp-bio">{p.bio}</p>}
          <div className="pp-meta">
            {p.school && <span><Icon name="book" size={14} /> {p.school}{p.department ? ` · ${p.department}` : ""}{p.level ? ` · ${p.level}` : ""}</span>}
            <span><Icon name="calendar" size={14} /> {joinedLabel(p.joined)}</span>
          </div>
          {links.length > 0 && (
            <div className="pp-links">
              {links.map((l) => <a key={l.id} className="chip" href={l.href} target="_blank" rel="noopener noreferrer nofollow"><Icon name={l.id === "website" ? "globe" : "link"} size={14} /> {l.id === "website" ? l.value.replace(/\/.*$/, "") : l.label}</a>)}
            </div>
          )}
          <div className="pp-stats">
            <div><b>{p.hosted_count}</b><small>{p.hosted_count === 1 ? "event hosted" : "events hosted"}</small></div>
            {!p.is_me && session && <div><b>{p.shared_groups}</b><small>{p.shared_groups === 1 ? "group in common" : "groups in common"}</small></div>}
          </div>
          <div className="row gap center-row">
            {p.is_me ? <Link className="btn primary" to="/me?edit=1"><Icon name="edit" size={16} /> Edit profile</Link>
              : session ? <button className="btn primary" onClick={() => openDm(p.id, nav)}><Icon name="chat" size={16} /> Message</button> : null}
            <button className="btn" onClick={share}><Icon name="share" size={16} /> Share profile</button>
          </div>
          {!session && (
            <div className="card pp-cta">
              <strong>Chat and go to events with {p.display_name.split(" ")[0]} on Porthio</strong>
              <small className="muted">Group chats, communities and event tickets. Free, and no phone number needed.</small>
              <Link className="btn primary" to={`/auth?mode=signup&next=${encodeURIComponent("/u/" + p.username)}`}>Create your free account</Link>
            </div>
          )}
        </section>

        <section>
          <h2 className="sec">Upcoming events</h2>
          {p.events.length === 0
            ? <p className="muted small">{p.is_me ? "Events you host will show here." : `${p.display_name.split(" ")[0]} isn't hosting anything right now.`}</p>
            : <div className="pp-events">
                {p.events.map((e) => (
                  <Link key={e.id} to={`/e/${e.id}`} className="pp-event">
                    <EventCover title={e.title} poster={e.poster_path} category={e.category} />
                    <span><strong>{e.title}</strong><small className="muted">{when(e.starts_at)}{e.venue ? " · " + e.venue : ""}</small></span>
                  </Link>
                ))}
              </div>}
        </section>
        {!!p.past_events?.length && (
          <section>
            <h2 className="sec">Past events</h2>
            <div className="pp-events">
              {p.past_events.map((e) => (
                <Link key={e.id} to={`/e/${e.id}`} className="pp-event past">
                  <EventCover title={e.title} poster={e.poster_path} category={e.category} />
                  <span><strong>{e.title}</strong><small className="muted">{pastWhen(e.starts_at)}{e.attendees > 0 ? ` · ${e.attendees} went` : ""}</small></span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </Shell>
  );
}
