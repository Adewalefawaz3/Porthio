// The owner console has its OWN sign-in, separate from the normal Porthio app.
// Being signed in to the app does not sign you in here, and the other way round.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, cleanError } from "./supabase";

const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const ops = createClient(SUPABASE_URL || "http://localhost", KEY || "missing", {
  auth: { storageKey: "porthio-ops-auth", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export async function arpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const { data, error } = await ops.rpc(fn, args).abortSignal(ctl.signal);
    if (error) throw new Error(cleanError(error.message));
    return data as T;
  } catch (e: any) {
    if (e?.name === "AbortError" || /Failed to fetch|NetworkError|Load failed|abort/i.test(String(e?.message))) throw new Error("No connection. Check your internet and try again.");
    throw e;
  } finally { clearTimeout(timer); }
}
