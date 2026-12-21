import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Shell } from "../components/Shell";
import { Avatar, Icon, Spinner, Tabs } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import Chat from "../components/group/Chat";
import Polls from "../components/group/Polls";
import Files from "../components/group/Files";
import Schedule from "../components/group/Schedule";
import Info, { type InfoTab } from "../components/group/Info";
import type { Ctx, Group as G, Member } from "../components/group/types";

type Tab = "chat" | "polls" | "files" | "schedule";

export default function Group() {
  const { id = "" } = useParams();
  const { session } = useAuth();
  const me = session!.user.id;
  const [params, setParams] = useSearchParams();
  const [group, setGroup] = useState<G | null | undefined>(undefined);
  const [members, setMembers] = useState<Map<string, Member>>(new Map());
  const [requests, setRequests] = useState(0);
  const [error, setError] = useState("");
  const tab = (params.get("tab") as Tab) || "chat";
  const info = params.get("info") as InfoTab | null;

  const loadGroup = useCallback(async () => {
    const { data, error } = await supabase.from("groups").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
    if (error) setError(errText(error));
    setGroup((data as G) || null);
  }, [id]);
  const loadMembers = useCallback(async () => {
    try {
      const rows = await rpc<Member[]>("group_members_list", { _group: id });
      setMembers(new Map(rows.map((r) => [r.user_id, r])));
    } catch { /* not a member */ }
  }, [id]);

  useEffect(() => { setGroup(undefined); loadGroup(); loadMembers(); }, [loadGroup, loadMembers]);
  const myRole = members.get(me)?.role || "member";
  const isAdmin = myRole === "owner" || myRole === "admin";

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    const { count } = await supabase.from("join_requests").select("user_id", { count: "exact", head: true }).eq("group_id", id);
    setRequests(count || 0);
  }, [id, isAdmin]);
  useEffect(() => {
    loadRequests();
    if (!isAdmin) return;
    const ch = supabase.channel(`g:${id}:req`).on("postgres_changes", { event: "*", schema: "public", table: "join_requests", filter: `group_id=eq.${id}` }, () => loadRequests()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, isAdmin, loadRequests]);

  const ctx: Ctx | null = useMemo(() => group ? { group, me, myRole, isAdmin, members, reloadMembers: loadMembers } : null, [group, me, myRole, isAdmin, members, loadMembers]);
  const setTab = (t: Tab) => { const p = new URLSearchParams(params); if (t === "chat") p.delete("tab"); else p.set("tab", t); setParams(p, { replace: true }); };
  const setInfo = (t: InfoTab | null) => { const p = new URLSearchParams(params); if (t) p.set("info", t); else p.delete("info"); setParams(p, { replace: true }); };
  const refresh = () => { loadGroup(); loadMembers(); loadRequests(); };

  if (group === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!group || !ctx) return (
    <Shell>
      <div className="page narrow center">
        <h2>You can't see this group</h2>
        <p className="muted">{error || "You may not be a member yet, or the group was deleted. Ask for an invite link."}</p>
        <Link to="/chats" className="btn">Back to chats</Link>
      </div>
    </Shell>
  );

  return (
    <Shell hideNav>
      <div className="group-page">
        <header className="group-head">
          <Link to="/chats" className="icon-btn" aria-label="Back"><Icon name="back" /></Link>
          <button className="group-title" onClick={() => setInfo("overview")}>
            <Avatar name={group.name} seed={group.id} size={38} />
            <span className="grow"><strong className="ellipsis">{group.name}</strong><small className="muted">{members.size} {members.size === 1 ? "member" : "members"} · tap for info</small></span>
          </button>
          <button className="icon-btn badge-wrap" onClick={() => setInfo(isAdmin && requests ? "requests" : "overview")} aria-label="Group info">
            <Icon name="info" />{isAdmin && requests > 0 && <span className="badge">{requests}</span>}
          </button>
        </header>
        <Tabs value={tab} onChange={setTab} items={[{ id: "chat", label: "Chat" }, { id: "polls", label: "Polls" }, { id: "files", label: "Files" }, { id: "schedule", label: "Schedule" }]} />
        <div className="group-body">
          {tab === "chat" && <Chat ctx={ctx} />}
          {tab === "polls" && <Polls ctx={ctx} />}
          {tab === "files" && <Files ctx={ctx} />}
          {tab === "schedule" && <Schedule ctx={ctx} />}
        </div>
      </div>
      <Info ctx={ctx} open={!!info} tab={info || "overview"} setTab={(t) => setInfo(t)} onClose={() => setInfo(null)} onChanged={refresh} requests={requests} />
    </Shell>
  );
}
