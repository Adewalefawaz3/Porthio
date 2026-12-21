import { useEffect, useState } from "react";
import { Empty, Spinner } from "../ui";
import { supabase } from "../../lib/supabase";
import { ago } from "../../lib/util";
import { FileChip } from "./Chat";
import type { Ctx, Msg } from "./types";

export default function Files({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Msg[] | null>(null);
  useEffect(() => {
    const t = setTimeout(async () => {
      let query = supabase.from("messages").select("*").eq("group_id", ctx.group.id).eq("kind", "file").is("deleted_at", null)
        .order("id", { ascending: false }).limit(200);
      const term = q.trim().replace(/[%_,()]/g, "");
      if (term) query = query.ilike("file_name", `%${term}%`);
      const { data } = await query;
      setRows((data || []) as Msg[]);
    }, 250);
    return () => clearTimeout(t);
  }, [q, ctx.group.id]);
  return (
    <div className="tab-page">
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files by name or course code" />
      {!rows && <Spinner />}
      {rows && rows.length === 0 && <Empty title={q ? "Nothing matches" : "No files yet"} text={q ? undefined : "Files and pictures shared in the chat appear here, so nobody has to scroll for handouts."} />}
      <div className="stack">
        {rows?.map((m) => (
          <div className="file-row" key={m.id}>
            <FileChip m={m} />
            <small className="muted">{ctx.members.get(m.user_id)?.display_name || "Member"} · {ago(m.created_at)}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
