import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Icon, Logo } from "../components/ui";

export default function Landing() {
  const { session } = useAuth();
  if (session) return <Navigate to="/chats" replace />;
  return (
    <div className="landing">
      <header className="land-top">
        <div className="brand"><Logo size={32} /><span>Porthio</span></div>
        <Link to="/auth" className="btn ghost sm">Sign in</Link>
      </header>
      <section className="hero">
        <h1>Your class group and campus events, in any browser.</h1>
        <p>No phone number, SIM or WhatsApp needed. Open Porthio on your phone, a friend's laptop or a cybercafé computer and pick up where you left off.</p>
        <div className="hero-cta">
          <Link to="/auth?mode=signup" className="btn primary lg">Create free account</Link>
          <Link to="/events" className="btn lg">Browse events</Link>
        </div>
      </section>
      <section className="pillars">
        <div className="pillar">
          <Icon name="chat" size={26} />
          <h2>Groups</h2>
          <p>Share one link. You choose: let people in straight away, or approve each request.</p>
        </div>
        <div className="pillar">
          <Icon name="file" size={26} />
          <h2>Class tools</h2>
          <p>Announcements people can't miss, polls, voice notes, a files tab and the week's schedule.</p>
        </div>
        <div className="pillar">
          <Icon name="ticket" size={26} />
          <h2>Events</h2>
          <p>Publish an event, give out free or paid tickets, and check people in with a phone camera.</p>
        </div>
        <div className="pillar">
          <Icon name="shield" size={26} />
          <h2>Safe on shared computers</h2>
          <p>Tick "shared device" and you are signed out when you leave. Report anything that feels wrong.</p>
        </div>
      </section>
      <footer className="land-foot">Porthio. Built for Nigerian students.</footer>
    </div>
  );
}
