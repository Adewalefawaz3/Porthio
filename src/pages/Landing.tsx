import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Brand, Icon } from "../components/ui";
import { SiteFooter } from "./InfoPages";
import { usePageMeta } from "../lib/seo";

/** Little phone-style chat preview used on the home and sign-in pages. */
export function ChatMock() {
  return (
    <div className="phone">
      <div className="phone-head">
        <span className="dot-av">TC</span>
        <span className="grow"><strong>Tech Builders Ilorin</strong><small>248 members · 19 online</small></span>
      </div>
      <div className="phone-body">
        <div className="day-pill">Today</div>
        <div className="mb ann"><b>📣 Announcement · Admin</b>Meetup this Saturday, 4pm. Tickets are free, grab yours below.</div>
        <div className="mb them"><i>Tolu</i>Who's coming? 🙌</div>
        <div className="mock-event"><span className="me-art">💻</span><span className="grow"><strong>Builders Meetup</strong><small>Sat 4:00 PM · Free</small></span><span className="me-btn">Get ticket</span></div>
        <div className="mb me">I'm in! Got my ticket 🎟️</div>
        <div className="mb them voice"><span className="play-dot">▶</span><span className="wave" /><small>0:14</small></div>
      </div>
      <div className="phone-compose"><span>Message</span><span className="send-dot">➤</span></div>
    </div>
  );
}

export default function Landing() {
  usePageMeta(null);
  const { session } = useAuth();
  if (session) return <Navigate to="/chats" replace />;
  return (
    <div className="landing">
      <div className="land-glow" aria-hidden />
      <header className="land-top">
        <Brand size={34} />
        <nav className="land-nav">
          <Link to="/explore">Explore</Link>
          <Link to="/events">Events</Link>
          <Link to="/explore">Communities</Link>
        </nav>
        <div className="row gap-xs">
          <Link to="/auth" className="btn ghost sm">Sign in</Link>
          <Link to="/auth?mode=signup" className="btn primary sm hide-xs">Get started</Link>
        </div>
      </header>

      <section className="hero split">
        <div className="hero-copy">
          <span className="hero-badge"><Icon name="sparkle" size={14} /> More than conversations. A place to connect.</span>
          <h1>Meet your people. <span className="grad-text">Find your place.</span></h1>
          <p>Chat with people, build communities, discover events and stay connected to everything happening around you. No phone number needed. Works in any browser.</p>
          <div className="hero-cta">
            <Link to="/auth?mode=signup" className="btn primary lg">Get started, it's free</Link>
            <Link to="/events" className="btn lg">Explore events</Link>
          </div>
          <p className="hero-tag">Connect <i /> Discover <i /> Grow</p>
        </div>
        <div className="hero-visual"><ChatMock /></div>
      </section>

      <section className="land-sec">
        <h2 className="sec-title">What you can do on Porthio</h2>
        <div className="pillars four">
          {[
            ["chat", "t-orange", "Chat and connect", "Group chats, announcements, voice notes, voice calls, polls and file sharing."],
            ["users", "t-blue", "Build communities", "Create spaces, approve members and bring people together, publicly or privately."],
            ["calendar", "t-purple", "Discover events", "Find what's happening near you, save dates and share with friends."],
            ["ticket", "t-pink", "Get your tickets", "Register or buy tickets, keep your QR pass ready and join the event chat."],
          ].map(([icon, tone, h, p]) => (
            <div className="pillar" key={h}>
              <span className={"tile " + tone}><Icon name={icon} size={20} /></span>
              <h3>{h}</h3>
              <p>{p}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="how">
        <h2>How Porthio works</h2>
        <ol>
          <li><b>1</b><span><strong>Create your account</strong><small>Email or Google. No phone number or OTP.</small></span></li>
          <li><b>2</b><span><strong>Find your people</strong><small>Join communities, open an invite link, or start your own.</small></span></li>
          <li><b>3</b><span><strong>Connect and discover</strong><small>Chat, share and find what's happening.</small></span></li>
        </ol>
      </section>

      <section className="land-sec">
        <h2 className="sec-title">Built for every kind of community</h2>
        <p className="sec-sub">Starting with Nigerian universities, and designed to grow with you.</p>
        <div className="aud-chips">
          {["🎓 Universities and student communities", "🎭 Clubs and associations", "🎟️ Event organisers", "🎥 Creators and their audiences", "💼 Businesses and professional communities"].map((a) => <span key={a}>{a}</span>)}
        </div>
      </section>

      <section className="land-sec trust">
        {[["lock", "Safe on shared computers", "Tick “shared device” and you're signed out when you leave."], ["shield", "You control who joins", "Approve each new member or auto-accept. Remove and block in a tap."], ["flag", "Report anything", "Messages, groups and events can be reported and reviewed."]].map(([i, h, p]) => (
          <div key={h} className="trust-item"><Icon name={i} size={20} /><span><strong>{h}</strong><small>{p}</small></span></div>
        ))}
      </section>

      <section className="land-cta">
        <h2>There's a place for you on Porthio.</h2>
        <p className="muted">Connect with people, discover communities and be part of what's happening.</p>
        <Link to="/auth?mode=signup" className="btn primary lg">Create your free account</Link>
      </section>
      <SiteFooter />
    </div>
  );
}
