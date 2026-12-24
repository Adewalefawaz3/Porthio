import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/auth";
import { RequireAuth, Shell } from "./components/Shell";
import { Spinner, Toaster } from "./components/ui";
import ErrorBoundary from "./components/ErrorBoundary";
import CallCenter from "./components/CallCenter";
import { CallProvider } from "./lib/call";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Chats from "./pages/Chats";

const Reset = lazy(() => import("./pages/Reset"));
const NewGroup = lazy(() => import("./pages/NewGroup"));
const JoinCode = lazy(() => import("./pages/Join").then((m) => ({ default: m.JoinCode })));
const JoinPreview = lazy(() => import("./pages/Join").then((m) => ({ default: m.JoinPreview })));
const Group = lazy(() => import("./pages/Group"));
const Events = lazy(() => import("./pages/Events"));
const Feed = lazy(() => import("./pages/Feed"));
const Explore = lazy(() => import("./pages/Explore"));
const Info = lazy(() => import("./pages/InfoPages"));
const EventForm = lazy(() => import("./pages/EventForm"));
const EventPage = lazy(() => import("./pages/EventPage"));
const Manage = lazy(() => import("./pages/Manage"));
const Scan = lazy(() => import("./pages/Scan"));
const Tickets = lazy(() => import("./pages/Tickets"));
const TicketView = lazy(() => import("./pages/Tickets").then((m) => ({ default: m.TicketView })));
const PayReturn = lazy(() => import("./pages/PayReturn"));
const Me = lazy(() => import("./pages/Me"));
const Profile = lazy(() => import("./pages/Profile"));
const Campus = lazy(() => import("./pages/Campus"));
const LinkDevice = lazy(() => import("./pages/LinkDevice"));
const Admin = lazy(() => import("./pages/Admin"));
const Promote = lazy(() => import("./pages/Promote"));
const Devices = lazy(() => import("./pages/Devices"));
const Payouts = lazy(() => import("./pages/Payouts"));
const Community = lazy(() => import("./pages/Community"));
const NewCommunity = lazy(() => import("./pages/NewCommunity"));
const CommunityInvite = lazy(() => import("./pages/NewCommunity").then((m) => ({ default: m.CommunityInvite })));

const P = ({ children }: { children: React.ReactNode }) => <RequireAuth>{children}</RequireAuth>;

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <CallProvider>
        <ErrorBoundary>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/reset" element={<Reset />} />
            <Route path="/j/:code" element={<JoinPreview />} />
            <Route path="/events" element={<Events />} />
            <Route path="/events/feed" element={<Feed />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/about" element={<Info page="about" />} />
            <Route path="/help" element={<Info page="help" />} />
            <Route path="/privacy" element={<Info page="privacy" />} />
            <Route path="/terms" element={<Info page="terms" />} />
            <Route path="/guidelines" element={<Info page="guidelines" />} />
            <Route path="/e/:id" element={<EventPage />} />
            <Route path="/chats" element={<P><Chats /></P>} />
            <Route path="/chats/new" element={<P><NewGroup /></P>} />
            <Route path="/join" element={<P><JoinCode /></P>} />
            <Route path="/g/:id" element={<P><Group /></P>} />
            <Route path="/events/new" element={<P><EventForm /></P>} />
            <Route path="/e/:id/edit" element={<P><EventForm /></P>} />
            <Route path="/e/:id/manage" element={<P><Manage /></P>} />
            <Route path="/scan/:id" element={<P><Scan /></P>} />
            <Route path="/tickets" element={<P><Tickets /></P>} />
            <Route path="/tickets/:id" element={<P><TicketView /></P>} />
            <Route path="/pay/return" element={<P><PayReturn /></P>} />
            <Route path="/me" element={<P><Me /></P>} />
            <Route path="/u/:username" element={<Profile />} />
            <Route path="/link/:id" element={<P><LinkDevice /></P>} />
            <Route path="/ops-w4zh29wbr3wm" element={<Admin />} />
            <Route path="/promote" element={<P><Promote /></P>} />
            <Route path="/campus" element={<P><Campus /></P>} />
            <Route path="/me/devices" element={<P><Devices /></P>} />
            <Route path="/me/payouts" element={<P><Payouts /></P>} />
            <Route path="/c/:id" element={<Community />} />
            <Route path="/cj/:code" element={<CommunityInvite />} />
            <Route path="/communities/new" element={<P><NewCommunity /></P>} />
            <Route path="*" element={<Shell><div className="page narrow center stack"><h2>Page not found</h2><Link className="btn primary" to="/">Go home</Link></div></Shell>} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
        <CallCenter />
        <Toaster />
      </CallProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
