import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Brand, Icon } from "../components/ui";

/** Little phone-style chat preview used on the home and sign-in pages. */
export function ChatMock() {
  return (
    <div className="phone">
      <div className="phone-head">
        <span className="dot-av">CS</span>
        <span className="grow"><strong>CSC 300L</strong><small>128 members · 14 online</small></span>
      </div>
      <div className="phone-body">
        <div className="day-pill">Today</div>
        <div className="mb ann"><b>📣 Announcement · Admin</b>Test moved to Friday 10am, LT 2. Bring your ID card.</div>
        <div className="mb them"><i>Tolu</i>Who has the past questions? 🙏</div>
        <div className="mb them file"><span className="fx">PDF</span><span>CSC301 past Qs.pdf<small>1.2 MB</small></span></div>
        <div className="mb me">You're a legend 🔥</div>
        <div className="mb them voice"><span className="play-dot">▶</span><span className="wave" /><small>0:14</small></div>
        <div className="mock-poll"><span>📊 Extra class: which day?</span><i style={{ width: "68%" }}><b>Saturday · 68%</b></i><i style={{ width: "32%" }}><b>Sunday · 32%</b></i></div>
      </div>
      <div className="phone-compose"><span>Message</span><span className="send-dot">➤</span></div>
    </div>
  );
}

export default function Landing() {
  const { session } = useAuth();
  if (session) return <Navigate to="/chats" replace />;
  return (
    <div className="landing">
      <div className="land-glow" aria-hidden />
      <header className="land-top">
        <Brand size={34} />
        <div className="row gap-xs">
          <Link to="/events" className="btn ghost sm">Events</Link>
          <Link to="/auth" className="btn sm">Sign in</Link>
        </div>
      </header>

      <section className="hero split">
        <div className="hero-copy">
          <span className="hero-badge"><Icon name="sparkle" size={14} /> Built for Nigerian students</span>
          <h1>The group chat for your <span className="grad-text">whole class.</span></h1>
          <p>Class updates, hostel gist, club plans and campus events in one place. No phone number, no SIM, no app download. Works on any phone, laptop or café PC.</p>
          <div className="hero-cta">
            <Link to="/auth?mode=signup" className="btn primary lg">Start chatting, it's free</Link>
            <Link to="/join" className="btn lg"><Icon name="link" size={18} /> I have an invite code</Link>
          </div>
          <p className="hero-tag">Connect <i /> Discover <i /> Grow</p>
        </div>
        <div className="hero-visual"><ChatMock /></div>
      </section>

      <section className="pillars">
        {[
          ["megaphone", "t-orange", "Announcements nobody misses", "Pinned to the top, with “seen by 96 of 128” so reps know who got the message."],
          ["shield", "t-blue", "You control who gets in", "One invite link. Approve each request, or let people in straight away. Remove spammers in a tap."],
          ["mic", "t-pink", "Voice notes, polls and files", "Everything a class group needs: past questions, quick polls, timetables and voice notes."],
          ["lock", "t-green", "Safe on shared computers", "Tick “shared device” and you're signed out when you leave. No one sees your chats on a café PC."],
          ["ticket", "t-purple", "Campus events with tickets", "Find parties, talks and shows. Get a QR ticket and join the official event chat."],
          ["sparkle", "t-teal", "Light on data", "Opens fast on weak networks and installs on your home screen like an app."],
        ].map(([icon, tone, h, p]) => (
          <div className="pillar" key={h}>
            <span className={"tile " + tone}><Icon name={icon} size={20} /></span>
            <h2>{h}</h2>
            <p>{p}</p>
          </div>
        ))}
      </section>

      <section className="how">
        <h2>Up and running in a minute</h2>
        <ol>
          <li><b>1</b><span><strong>Sign up with email</strong><small>No phone number or OTP code.</small></span></li>
          <li><b>2</b><span><strong>Create your class group</strong><small>Name it, choose who can join.</small></span></li>
          <li><b>3</b><span><strong>Drop the link in your class</strong><small>Classmates join from any browser.</small></span></li>
        </ol>
      </section>

      <section className="land-cta">
        <h2>Bring your class together.</h2>
        <Link to="/auth?mode=signup" className="btn primary lg">Create free account</Link>
      </section>
      <footer className="land-foot"><Brand size={22} /> <span>Made in Nigeria for students, clubs and communities.</span></footer>
    </div>
  );
}
