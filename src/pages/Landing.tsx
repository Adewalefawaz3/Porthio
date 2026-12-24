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
        <span className="dot-av">CS</span>
        <span className="grow"><strong>CSC 200L · Class group</strong><small>186 members · 24 online</small></span>
      </div>
      <div className="phone-body">
        <div className="day-pill">Today</div>
        <div className="mb ann"><b>📣 Announcement · Class rep</b>CSC 201 test moved to Friday, 10am. LT2.</div>
        <div className="mb them"><i>Tolu</i>Who has the past questions? 😩</div>
        <div className="mock-event"><span className="me-art">📝</span><span className="grow"><strong>CSC 201 past questions</strong><small>2019–2023 · 142 opens</small></span><span className="me-btn">Open</span></div>
        <div className="mb me">Lifesaver 🙏 Study group tonight?</div>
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
          <Link to="/explore">Communities</Link>
          <Link to="/events">Events</Link>
          <Link to="/about">About</Link>
        </nav>
        <div className="row gap-xs">
          <Link to="/auth" className="btn ghost sm">Sign in</Link>
          <Link to="/auth?mode=signup" className="btn primary sm hide-xs">Get started</Link>
        </div>
      </header>

      <section className="hero split">
        <div className="hero-copy">
          <span className="hero-badge"><Icon name="sparkle" size={14} /> Made for Nigerian students</span>
          <h1>Your campus, <span className="grad-text">in one tab.</span></h1>
          <p>Class and hostel group chats, past questions and notes from your department, campus ideas, and the events everyone's going to. No phone number needed. Works on any phone or laptop, even at a cybercafé.</p>
          <div className="hero-cta">
            <Link to="/auth?mode=signup&next=%2Fcampus" className="btn primary lg">Join your campus, it's free</Link>
            <Link to="/explore" className="btn lg">Find your communities</Link>
          </div>
          <p className="hero-tag">Chat <i /> Study <i /> Share ideas <i /> Turn up</p>
        </div>
        <div className="hero-visual"><ChatMock /></div>
      </section>

      <section className="land-sec">
        <h2 className="sec-title">Everything your campus life needs</h2>
        <div className="pillars four">
          {[
            ["chat", "t-orange", "Class, hostel and private chats", "Group chats for your class, hall and clubs, plus private chats. Announcements, voice notes, polls and group calls for up to 50 people."],
            ["book", "t-blue", "Notes and past questions", "Find and share past questions, notes and slides for your courses, sorted by department and course code."],
            ["sparkle", "t-purple", "Campus ideas", "Post ideas for campus life, study groups or businesses. Everyone votes, and the best ones rise to the top."],
            ["ticket", "t-pink", "Events and tickets", "Parties, conferences and departmental dinners. Buy your ticket and keep the QR pass on your phone."],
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
          <li><b>1</b><span><strong>Sign up in a minute</strong><small>Email or Google. No phone number needed.</small></span></li>
          <li><b>2</b><span><strong>Pick your school and department</strong><small>You land with your coursemates, their notes and the groups everyone is in.</small></span></li>
          <li><b>3</b><span><strong>Chat, study, share</strong><small>Join your class group, grab past questions, and vote on campus ideas.</small></span></li>
        </ol>
      </section>

      <section className="land-sec">
        <h2 className="sec-title">Built for campus, open to everyone</h2>
        <p className="sec-sub">Starting with Nigerian universities and polytechnics.</p>
        <div className="aud-chips">
          {["🎓 Class and department groups", "🏠 Hostels and halls", "📚 Study groups", "🎭 Clubs, fellowships and associations", "🎟️ Student event organisers", "💼 Student businesses"].map((a) => <span key={a}>{a}</span>)}
        </div>
      </section>

      <section className="land-sec trust">
        {[["lock", "Safe on shared computers", "Tick “shared device” and you're signed out when you leave."], ["shield", "You control who joins", "Approve each new member or auto-accept. Remove and block in a tap."], ["flag", "Report anything", "Messages, groups and events can be reported and reviewed."]].map(([i, h, p]) => (
          <div key={h} className="trust-item"><Icon name={i} size={20} /><span><strong>{h}</strong><small>{p}</small></span></div>
        ))}
      </section>

      <section className="land-cta">
        <h2>Your coursemates are already sharing.</h2>
        <p className="muted">Join your campus on Porthio: chats, past questions, ideas and events in one place.</p>
        <Link to="/auth?mode=signup&next=%2Fcampus" className="btn primary lg">Create your free account</Link>
      </section>
      <SiteFooter />
    </div>
  );
}
