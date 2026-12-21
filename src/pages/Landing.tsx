import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Brand, Icon, Logo, Wordmark } from "../components/ui";

export default function Landing() {
  const { session } = useAuth();
  if (session) return <Navigate to="/chats" replace />;
  return (
    <div className="landing">
      <div className="land-glow" aria-hidden />
      <header className="land-top">
        <Brand size={34} />
        <Link to="/auth" className="btn ghost sm">Sign in</Link>
      </header>

      <section className="hero">
        <div className="hero-mark"><Logo size={96} /></div>
        <h1>Your groups and events,<br /><span className="grad-text">in any browser.</span></h1>
        <p className="hero-tag">Connect <i /> Discover <i /> Grow</p>
        <p>No phone number, SIM or app download. Open <Wordmark size={17} /> on your phone, a friend's laptop or a cybercafé PC and pick up where you left off.</p>
        <div className="hero-cta">
          <Link to="/auth?mode=signup" className="btn primary lg">Create free account</Link>
          <Link to="/events" className="btn lg">Explore events</Link>
        </div>
      </section>

      <section className="showcase" aria-hidden>
        <div className="mock chat-mock">
          <div className="mock-head"><span className="dot-av">CS</span><span><strong>CSC 300L</strong><small>128 members</small></span></div>
          <div className="mb them">Test moved to Friday 10am</div>
          <div className="mb ann"><b>📣 Announcement</b>Bring your ID card to the hall.</div>
          <div className="mb me">Noted, thanks! 🙏</div>
          <div className="mock-poll"><span>Extra class day?</span><i style={{ width: "68%" }}><b>Saturday · 68%</b></i></div>
        </div>
        <div className="mock pass-mock">
          <small className="eyebrow">Gate access · Boarding pass</small>
          <div className="pass-times"><span><small>Gates</small><b>6:00 PM</b><small>Dec 27</small></span><span className="ar">→</span><span><small>Close</small><b>11:30 PM</b><small>Dec 27</small></span></div>
          <div className="pass-cut" />
          <div className="pass-foot"><span><small>Ticket</small><b>Regular · ₦3,000</b></span><span className="qr-mini" /></div>
        </div>
      </section>

      <section className="pillars">
        {[
          ["users", "Groups that stay calm", "One invite link. You choose: let people in straight away, or approve each request. Announcements, polls, voice notes and files."],
          ["ticket", "Events with real tickets", "Publish an event page, sell or give out tickets, and scan QR codes at the gate with any phone."],
          ["lock", "Safe on shared computers", "Tick “shared device” and you're signed out when you leave. Nobody sees your chats on a café PC."],
          ["sparkle", "Light on data", "Opens fast on 3G, installs like an app, and keeps working when your network drops."],
        ].map(([icon, h, p]) => (
          <div className="pillar" key={h}>
            <span className="tile t-orange"><Icon name={icon} size={22} /></span>
            <h2>{h}</h2>
            <p>{p}</p>
          </div>
        ))}
      </section>

      <section className="land-cta">
        <h2>Bring your people together.</h2>
        <Link to="/auth?mode=signup" className="btn primary lg">Get started, it's free</Link>
      </section>
      <footer className="land-foot"><Brand size={22} /> <span>Built in Nigeria for students, creators and communities.</span></footer>
    </div>
  );
}
