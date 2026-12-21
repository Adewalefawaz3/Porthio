import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Spinner } from "../components/ui";
import { supabase } from "../lib/supabase";

// Paystack sends people back here. The ticket is only issued after the server checks the payment with Paystack.
export default function PayReturn() {
  const [params] = useSearchParams();
  const ref = params.get("reference") || params.get("trxref") || "";
  const [state, setState] = useState<{ status: "checking" | "ok" | "pending" | "failed"; ticket?: string; msg?: string }>({ status: "checking" });
  useEffect(() => {
    let tries = 0; let stop = false;
    async function check() {
      const { data, error } = await supabase.functions.invoke("verify-payment", { body: { reference: ref } });
      if (stop) return;
      if (!error && data?.ok) return setState({ status: "ok", ticket: data.ticket_id });
      if (!error && data?.status && data.status !== "success" && data.status !== "ongoing" && data.status !== "pending") return setState({ status: "failed", msg: data.message });
      if (++tries < 6) setTimeout(check, 3000);
      else setState({ status: "pending" });
    }
    if (ref) check(); else setState({ status: "failed", msg: "No payment reference." });
    return () => { stop = true; };
  }, [ref]);
  return (
    <Shell>
      <PageHead title="Payment" />
      <div className="page narrow center stack">
        {state.status === "checking" && <><Spinner /><p>Confirming your payment with Paystack...</p></>}
        {state.status === "ok" && <><h2>You're in!</h2><p>Your ticket is ready.</p><Link className="btn primary lg" to={`/tickets/${state.ticket}`}>Show my ticket</Link></>}
        {state.status === "pending" && <><h2>Still confirming</h2><p className="muted">Paystack hasn't confirmed yet. Your ticket appears in My tickets as soon as it does. You won't be charged twice.</p><Link className="btn" to="/tickets">My tickets</Link></>}
        {state.status === "failed" && <><h2>Payment not completed</h2><p className="muted">{state.msg || "No money was taken for this ticket."}</p><Link className="btn" to="/events">Back to events</Link></>}
      </div>
    </Shell>
  );
}
