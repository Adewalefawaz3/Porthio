import { Link } from "react-router-dom";
import { usePageMeta } from "../lib/seo";
import { Brand } from "../components/ui";

export const CONTACT_EMAIL = "support@porthio.com";
const UPDATED = "23 December 2026";

const contact = CONTACT_EMAIL
  ? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
  : <>the <strong>Report</strong> button in the app (a contact email is coming soon)</>;

const PAGES: Record<string, { title: string; body: JSX.Element }> = {
  about: {
    title: "About Porthio",
    body: <>
      <p className="lead">Porthio is a place to connect with people, discover communities and find events worth being part of.</p>
      <p>We started with Nigerian university students, who told us the same things again and again: class groups are chaotic, not everyone has a phone that works all the time, and the best campus events are hard to find. Porthio works in any browser, on a phone, a laptop or a café computer, with no phone number or SIM needed.</p>
      <h2>What you can do</h2>
      <ul>
        <li><strong>Chat and connect:</strong> group chats with announcements, polls, voice notes, files and voice calls.</li>
        <li><strong>Build communities:</strong> create a space, approve members, and list it in Explore if you want it to be found.</li>
        <li><strong>Discover events:</strong> find what's happening, save it, and share it with friends.</li>
        <li><strong>Get your tickets:</strong> free or paid, with a QR pass for the gate and an official chat for attendees.</li>
      </ul>
      <h2>Who it's for</h2>
      <p>Students and campus communities first. We're designing Porthio to grow with clubs and associations, event organisers, creators and their audiences, and professional communities.</p>
    </>,
  },
  help: {
    title: "Help and support",
    body: <>
      <h2>Getting started</h2>
      <ul>
        <li><strong>Join a group:</strong> open the invite link someone shared, or go to <em>Chats</em>, tap the link icon and type the code.</li>
        <li><strong>Start a group:</strong> tap the orange <em>+</em> button, then <em>New group</em>. Choose who can join: <em>Anyone with the link</em>, or <em>Only people you approve</em>.</li>
        <li><strong>Find communities:</strong> open <em>Explore</em>. A community is a bigger space with several rooms (like General, Announcements and Academics). Only public communities appear there; groups stay private chats you join by link.</li>
        <li><strong>Get a ticket:</strong> open an event and tap <em>Get ticket</em>. Your QR pass is in <em>Tickets</em>.</li>
      </ul>
      <h2>Common questions</h2>
      <p><strong>I forgot my password.</strong> On the sign-in screen tap <em>Forgot password?</em> and we'll email you a reset link.</p>
      <p><strong>I'm on a friend's or café computer.</strong> Tick "I'm on a shared or public computer" when you sign in. You'll be signed out when you close the tab or after 20 idle minutes.</p>
      <p><strong>I paid but don't see my ticket.</strong> Wait a minute and open <em>Tickets</em> again. Payments are confirmed with Paystack before a ticket is issued, and you're never charged twice for the same checkout.</p>
      <p><strong>How do people find me?</strong> Everyone has a profile at porthio.com/u/<em>username</em>. Set your photo, bio and links in <em>Profile → Edit profile</em>, and tap <em>Share</em> to send your link.</p>
      <p><strong>I signed up with Google. Can I use a password too?</strong> Yes. Go to <em>Profile → Set a password</em>, then sign in with either.</p>
      <p><strong>How do I delete my account?</strong> <em>Profile → Delete account</em>. Your profile is removed and you leave all groups. If you host an upcoming event with sold tickets, cancel it first.</p>
      <p><strong>Someone is harassing or scamming people.</strong> Tap and hold the message (or open the group or event) and choose <em>Report</em>. Group admins can also remove and block members.</p>
      <h2>Contact</h2>
      <p>Email {contact}. We usually reply within a day. You can also use the <strong>Report</strong> button on any message, group or event.</p>
    </>,
  },
  guidelines: {
    title: "Community guidelines",
    body: <>
      <p className="lead">Porthio works when people feel safe to show up. These rules apply everywhere on Porthio: chats, communities, events and profiles.</p>
      <ul>
        <li><strong>Be respectful.</strong> No harassment, bullying, threats or hate based on who someone is.</li>
        <li><strong>No scams or fraud.</strong> No fake events, fake tickets, "double your money" schemes or requests for people's passwords or OTP codes.</li>
        <li><strong>No sexual content involving minors</strong>, ever, and no sharing intimate images of anyone without consent.</li>
        <li><strong>No spam.</strong> Don't flood groups, mass-message strangers or post the same promotion everywhere.</li>
        <li><strong>Respect privacy.</strong> Don't share other people's phone numbers, addresses or private photos without permission.</li>
        <li><strong>Events must be real.</strong> Organisers must describe events honestly and honour the tickets they sell.</li>
        <li><strong>Follow the law.</strong> No illegal goods, services or activity.</li>
      </ul>
      <p>Group admins can remove and block members. Anyone can report content. We review reports and may remove content, close groups, cancel events or suspend accounts that break these rules.</p>
    </>,
  },
  privacy: {
    title: "Privacy policy",
    body: <>
      <p className="muted small">Last updated {UPDATED}. This is a plain-language draft and should be reviewed by a lawyer before a public launch.</p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name, username, email address, and anything you add to your profile: photo, bio, school or organisation, and social links.</li>
        <li><strong>What you share:</strong> messages, voice notes, files, polls and photos you post in groups, and events you create.</li>
        <li><strong>Tickets and payments:</strong> tickets you get and orders you place. Card payments are handled by Paystack; we don't see or store your card details.</li>
        <li><strong>Basic technical data:</strong> sign-in sessions and error logs needed to keep the service working and secure.</li>
      </ul>
      <h2>How we use it</h2>
      <p>To run Porthio: show your messages to the right people, issue tickets, prevent abuse, and fix problems. We don't sell your personal data.</p>
      <h2>Who can see what</h2>
      <ul>
        <li>Your public profile (name, username, photo, bio, school, links and the public events you host) can be seen by anyone with the link. Your email is never shown.</li>
        <li>Group messages and files are visible only to members of that group.</li>
        <li>Public communities show their name, description, photo and member count in Explore, never their members or messages.</li>
        <li>Event organisers and their helpers see attendee names and ticket status for their events.</li>
      </ul>
      <h2>Where it's stored</h2>
      <p>Data is stored with our hosting providers (Supabase for the database and files, Cloudflare for the website). Messages are encrypted in transit (HTTPS) and protected by access rules; they are not end-to-end encrypted.</p>
      <h2>Your choices</h2>
      <p>You can edit your profile, remove your photo, leave groups and delete messages you sent. You can delete your account any time in <em>Profile → Delete account</em>. For a copy of your data, contact us at {contact}. We follow the Nigeria Data Protection Act 2023.</p>
    </>,
  },
  terms: {
    title: "Terms of service",
    body: <>
      <p className="muted small">Last updated {UPDATED}. This is a plain-language draft and should be reviewed by a lawyer before a public launch.</p>
      <h2>Using Porthio</h2>
      <p>By creating an account you agree to these terms and our <Link to="/guidelines">community guidelines</Link>. Keep your password safe; you're responsible for activity on your account.</p>
      <h2>Your content</h2>
      <p>You own what you post. You give Porthio permission to store and show it to the people you share it with, so the service can work. Don't post anything you don't have the right to share.</p>
      <h2>Groups and communities</h2>
      <p>Group owners and admins manage their groups, including who can join and who is removed. Porthio may remove content or groups that break our guidelines or the law.</p>
      <h2>Events and tickets</h2>
      <p>Organisers are responsible for their events, including what they promise, ticket prices, refunds and safety. Porthio charges a 4% fee on paid tickets. Payments are processed by Paystack, which pays organisers directly to the bank account they add. If an event is cancelled, refunds are handled by the organiser.</p>
      <h2>Ending your account</h2>
      <p>You can delete your account any time in <em>Profile → Delete account</em>. We may suspend accounts that break these terms.</p>
      <h2>The service</h2>
      <p>We work hard to keep Porthio available and secure, but it's provided "as is" and features may change. Contact us at {contact}.</p>
    </>,
  },
};

export default function InfoPages({ page }: { page: keyof typeof PAGES | string }) {
  const p = PAGES[page] || PAGES.about;
  usePageMeta(p.title.replace(/ · Porthio$/, ""));
  return (
    <div className="info-doc">
      <header className="land-top"><Link to="/"><Brand size={30} /></Link><Link to="/" className="btn sm">Home</Link></header>
      <article className="doc">
        <h1>{p.title}</h1>
        {p.body}
      </article>
      <SiteFooter />
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <Brand size={24} tagline />
      <nav>
        <Link to="/about">About Porthio</Link>
        <Link to="/help">Help and support</Link>
        <Link to="/guidelines">Community guidelines</Link>
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/terms">Terms of service</Link>
      </nav>
      <small className="muted">© {new Date().getFullYear()} Porthio. Made in Nigeria.</small>
    </footer>
  );
}
