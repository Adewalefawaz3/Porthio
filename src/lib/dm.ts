// Private (one-to-one) chats: find or create the chat with a person, then open it.
import { errText, rpc } from "./supabase";
import { toast } from "../components/ui";

export async function openDm(userId: string, nav: (to: string) => void) {
  try { nav(`/g/${await rpc<string>("open_dm", { _user: userId })}`); }
  catch (e) { toast(errText(e), "err"); }
}
