import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Spinner } from "../components/ui";
import { supabase } from "../lib/supabase";

// Paystack sends people back here. The ticket is only issued after the server checks the payment with Paystack.
export default function PayReturn() {
  const [params] = useSearchParams();
  const ref = params.get("reference") || params.get("trxref") || "";
  const isTest = ref.startsWith("gst_test_");
  const [state, setState] = useState<{ status: "checking" | "ok" | "test_ok" | "pending" | "failed"; ticket?: string; event?: string; msg?: string }>({ status: "checking" });
  useEffect(() => {
    let tries = 0; let stop = false;
    async function check() {
      const { data, error } = await supabase.functions.invoke("verify-payment", { body: { reference: ref } });
      if (stop) return;
      if (!error && data?.ok && data?.test) return setState({ status: "test_ok", event: data.event_id });
      if (!error && data?.ok) return setState({ status: "ok", ticket: data.ticket_id });
      // paid at Paystack but our check refused it: don't spin forever, tell them what to do
      if (!error && data?.status === "success" && data?.reason) return setState({ status: "failed", msg: `Paystack took the payment but we couldn't issue the ticket (${data.reason}). Contact the organiser with this reference: ${ref}` });
      if (!error && data?.status && data.status !== "success" && data.status !== "ongoing" && data.status !== "pending") return setState({ status: "failed", msg: data.message });
      if (++tries < 6) setTimeout(check, 3000);
      else setState({ status: "pending" });
    }
    if (ref) check(); else setState({ status: "failed", msg: "No payment reference." });
    return () => { stop = true; };
  }, [ref]);
  return (
    <Shell>
      <PageHead title={isTest ? "Test payment" : "Payment"} />
      <div className="page narrow center stack">
        {state.status === "checking" && <><Spinner /><p>Confirming your payment with Paystack…</p><small className="muted">This usually takes a few seconds.</small></>}
        {state.status === "ok" && <><h2>You're in!</h2><p>Your ticket is ready.</p><Link className="btn primary lg" to={`/tickets/${state.ticket}`}>Show my ticket</Link></>}
        {state.status === "test_ok" && <><span className="pr-badge">Test mode</span><h2>Test payment worked</h2><p className="muted">Paystack accepted the test card and Porthio confirmed it. Real buyers will get their ticket at this step. No money moved and no ticket was issued.</p>{state.event && <Link className="btn primary lg" to={`/e/${state.event}/manage`}>Back to Manage</Link>}</>}
        {state.status === "pending" && <><h2>Still confirming</h2><p className="muted">Paystack hasn't confirmed yet. Your ticket appears in My tickets as soon as it does. You won't be charged twice.</p><Link className="btn" to="/tickets">My tickets</Link></>}
        {state.status === "failed" && <><h2>{isTest ? "Test payment didn't finish" : "Payment not completed"}</h2><p className="muted">{state.msg || (isTest ? "Nothing was charged. Try again with the Paystack test card." : "No money was taken for this ticket. You can try again from the event page.")}</p><Link className="btn" to="/events">Back to events</Link></>}
      </div>
    </Shell>
  );
}
