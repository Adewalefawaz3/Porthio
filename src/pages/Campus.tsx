// Campus: the student hub. Notes and past questions shared by your department, a board of
// campus ideas people vote on, and the departments on Porthio at your school.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Shell } from "../components/Shell";
import { Avatar, Empty, ErrorBox, Icon, ReportSheet, Sheet, Spinner, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, rpc, supabase } from "../lib/supabase";
import { ago, fileSize } from "../lib/util";
import { usePageMeta } from "../lib/seo";
import { FACULTIES, IDEA_TAGS, LEVELS, RES_KINDS, SCHOOL_GROUPS, facultyOf } from "../lib/schools";
import { Picker } from "../components/Picker";

type Res = { id: string; school: string; department: string | null; course_code: string | null; title: string; kind: string; session: string | null;
  file_name: string | null; file_mime: string | null; file_size: number | null; url: string | null; has_file: boolean; downloads: number; created_at: string;
  uploader: string; uploader_name: string; uploader_username: string | null; votes: number; my_vote: boolean };
type Idea = { id: string; school: string | null; title: string; body: string | null; tag: string; created_at: string; author: string; author_name: string;
  author_username: string | null; author_avatar: string | null; votes: number; my_vote: boolean; comments: number };
type Overview = { students: number; resources: number; ideas: number; departments: { name: string; students: number; resources: number }[] };
type Tab = "resources" | "ideas" | "departments";

const kindOf = (k: string) => RES_KINDS.find((x) => x.id === k) || RES_KINDS[RES_KINDS.length - 1];

export default function Campus() {
  usePageMeta("Campus");
  const { session, profile, refreshProfile } = useAuth();
  const me = session!.user.id;
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "resources";
  const setTab = (t: Tab) => { const p = new URLSearchParams(params); p.set("tab", t); setParams(p, { replace: true }); };
  const school = profile?.school?.trim() || "";
  const [setup, setSetup] = useState(false);
  const [ov, setOv] = useState<Overview | null>(null);
  const [dept, setDept] = useState<string | null>(null); // null = my department (if set)
  const myDept = profile?.department;
  const filterDept = dept === null ? myDept || "" : dept;

  useEffect(() => { if (school) rpc<Overview>("campus_overview", { _school: school }).then(setOv).catch(() => {}); }, [school]);

  if (!school || setup) return (
    <Shell>
      <div className="page narrow stack campus-setup">
        <div className="cs-hero">
          <span className="cs-badge">🎓 Campus</span>
          <h1>Your campus, <span className="grad-text">in one tab.</span></h1>
          <p className="muted">Past questions and notes from your department, campus ideas people vote on, and the groups everyone in your school is in.</p>
        </div>
        <SchoolForm onSaved={() => { setSetup(false); refreshProfile(); }} onCancel={school ? () => setSetup(false) : undefined} />
      </div>
    </Shell>
  );

  return (
    <Shell>
      <header className="campus-head">
        <div className="ch-top">
          <div className="grow">
            <small className="muted">Campus</small>
            <h1 className="ellipsis">{school}</h1>
          </div>
          <button className="btn sm" onClick={() => setSetup(true)}><Icon name="edit" size={14} /> Change</button>
        </div>
        <div className="campus-stats">
          <span><b>{ov?.students ?? "–"}</b> students</span>
          <span><b>{ov?.resources ?? "–"}</b> resources</span>
          <span><b>{ov?.ideas ?? "–"}</b> ideas</span>
          {myDept && <span className="chip on sm-chip"><Icon name="book" size={12} /> {myDept}{profile?.level ? ` · ${profile.level}` : ""}</span>}
          {profile?.faculty && <span className="muted small">Faculty of {profile.faculty}</span>}
        </div>
        <div className="ip-tabs campus-tabs" role="tablist">
          {(["resources", "ideas", "departments"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "resources" ? "Notes & PQs" : t === "ideas" ? "Ideas" : "Departments"}
            </button>
          ))}
        </div>
      </header>
      <div className="page campus-page">
        {tab === "resources" && <Resources school={school} dept={filterDept} myDept={myDept || ""} setDept={setDept} me={me} onChanged={() => rpc<Overview>("campus_overview", { _school: school }).then(setOv).catch(() => {})} />}
        {tab === "ideas" && <Ideas school={school} me={me} />}
        {tab === "departments" && <Departments ov={ov} myDept={myDept || ""} pick={(d) => { setDept(d); setTab("resources"); }} />}
      </div>
    </Shell>
  );
}

/* ---------- school / department / level ---------- */
function deptGroups(faculty: string) {
  const f = FACULTIES.find((x) => x.name === faculty);
  return f ? [{ label: f.name, items: f.departments }, ...FACULTIES.filter((x) => x !== f).map((x) => ({ label: x.name, items: x.departments }))]
    : FACULTIES.map((x) => ({ label: x.name, items: x.departments }));
}
const FAC_GROUPS = [{ label: "Faculties", items: FACULTIES.map((f) => f.name) }];

function SchoolForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const { session, profile } = useAuth();
  const [school, setSchool] = useState(profile?.school || "");
  const [faculty, setFaculty] = useState(profile?.faculty || "");
  const [dept, setDept] = useState(profile?.department || "");
  const [level, setLevel] = useState(profile?.level || "");
  const [busy, setBusy] = useState(false);
  function pickDept(d: string) {
    setDept(d);
    const f = facultyOf(d);
    if (f) setFaculty(f);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (school.trim().length < 2) return toast("Choose your school", "err");
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ school: school.trim(), faculty: faculty.trim() || null, department: dept.trim() || null, level: level || null }).eq("id", session!.user.id);
    setBusy(false);
    if (error) toast(errText(error), "err"); else { toast("Saved", "ok"); onSaved(); }
  }
  return (
    <form className="card stack" onSubmit={save}>
      <Picker label="School" title="Choose your school" value={school} onChange={setSchool} groups={SCHOOL_GROUPS} placeholder="Choose your university or polytechnic"
        hint="All NUC-approved universities are listed. Type to search, e.g. “Ilorin”." />
      <Picker label="Faculty" title="Choose your faculty" value={faculty} onChange={setFaculty} groups={FAC_GROUPS} placeholder="Choose your faculty (optional)" />
      <Picker label="Department" title="Choose your department" value={dept} onChange={pickDept} groups={deptGroups(faculty)} placeholder="Choose your department (optional)"
        hint={faculty ? `Departments in ${faculty} are first.` : "Picking a department fills in its faculty."} />
      <label className="field"><span>Level <span className="opt-pill">Optional</span></span>
        <select value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">Choose</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      </label>
      <div className="row gap">
        {onCancel && <button type="button" className="btn grow" onClick={onCancel}>Cancel</button>}
        <button className="btn primary grow" disabled={busy || school.trim().length < 2}>{busy ? "Saving…" : "Go to my campus"}</button>
      </div>
      <small className="muted">Shown on your profile. You can change it any time.</small>
    </form>
  );
}

/* ---------- notes, past questions ---------- */
function Resources({ school, dept, myDept, setDept, me, onChanged }: { school: string; dept: string; myDept: string; setDept: (d: string | null) => void; me: string; onChanged: () => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [rows, setRows] = useState<Res[] | null>(null);
  const [err, setErr] = useState("");
  const [share, setShare] = useState(false);
  const [report, setReport] = useState<{ type: "resource"; id: string } | null>(null);
  const load = useCallback(async () => {
    setErr("");
    try { setRows(await rpc<Res[]>("campus_resources", { _school: school, _department: dept || null, _q: q.trim() || null, _kind: kind })); }
    catch (e) { setErr(errText(e)); }
  }, [school, dept, q, kind]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  async function open(r: Res) {
    const w = window.open("", "_blank"); // open now so phones don't block it
    try {
      const o = await rpc<{ file_path: string | null; url: string | null }>("open_resource", { _id: r.id });
      let href = o.url || "";
      if (o.file_path) {
        const { data, error } = await supabase.storage.from("resources").createSignedUrl(o.file_path, 600, { download: r.file_name || true });
        if (error || !data) throw error || new Error("File unavailable");
        href = data.signedUrl;
      }
      if (w) w.location.href = href; else location.href = href;
      setRows((rs) => rs?.map((x) => x.id === r.id ? { ...x, downloads: x.downloads + 1 } : x) || rs);
    } catch (e) { w?.close(); toast(errText(e), "err"); }
  }
  async function vote(r: Res) {
    setRows((rs) => rs?.map((x) => x.id === r.id ? { ...x, my_vote: !x.my_vote, votes: x.votes + (x.my_vote ? -1 : 1) } : x) || rs);
    try { await rpc("vote_resource", { _id: r.id, _on: !r.my_vote }); } catch (e) { toast(errText(e), "err"); load(); }
  }
  async function del(r: Res) {
    if (!confirm(`Delete "${r.title}"?`)) return;
    try {
      const path = await rpc<string | null>("delete_resource", { _id: r.id });
      if (path) await supabase.storage.from("resources").remove([path]);
      setRows((rs) => rs?.filter((x) => x.id !== r.id) || rs); onChanged(); toast("Deleted", "ok");
    } catch (e) { toast(errText(e), "err"); }
  }

  return (
    <div className="stack">
      <div className="res-tools">
        <label className="search-pill grow"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Course code or title, e.g. CSC 201" aria-label="Search notes and past questions" /></label>
        <button className="btn primary" onClick={() => setShare(true)}><Icon name="plus" size={16} /> Share</button>
      </div>
      <div className="chips">
        {myDept && <button className={"chip" + (dept ? " on" : "")} onClick={() => setDept(dept ? "" : myDept)}>{dept ? dept : "All departments"}</button>}
        <button className={"chip" + (!kind ? " on" : "")} onClick={() => setKind(null)}>Everything</button>
        {RES_KINDS.map((k) => <button key={k.id} className={"chip" + (kind === k.id ? " on" : "")} onClick={() => setKind(kind === k.id ? null : k.id)}>{k.icon} {k.label}</button>)}
      </div>
      {err && <ErrorBox error={err} onRetry={load} />}
      {!rows && !err && <Spinner />}
      {rows && rows.length === 0 && (
        <Empty title={q ? "Nothing matches yet" : dept ? `No ${dept} resources yet` : "Nothing shared yet"}
          text="Be the first: share your notes, slides or past questions. Your classmates will thank you before exams."
          action={<button className="btn primary" onClick={() => setShare(true)}><Icon name="plus" size={16} /> Share a resource</button>} />
      )}
      <div className="res-list">
        {rows?.map((r) => {
          const k = kindOf(r.kind);
          return (
            <div key={r.id} className="res-card">
              <span className="res-icon" aria-hidden>{k.icon}</span>
              <div className="grow res-main">
                <strong>{r.title}</strong>
                <small className="muted">{[r.course_code, k.label, r.session, r.department].filter(Boolean).join(" · ")}</small>
                <small className="muted">By {r.uploader_username ? <Link to={`/u/${r.uploader_username}`}>{r.uploader_name}</Link> : r.uploader_name} · {ago(r.created_at)} ago · {r.downloads} {r.downloads === 1 ? "open" : "opens"}{r.file_size ? ` · ${fileSize(r.file_size)}` : ""}</small>
                <div className="res-actions">
                  <button className="btn sm primary" onClick={() => open(r)}><Icon name={r.has_file ? "download" : "link"} size={14} /> {r.has_file ? "Open" : "Open link"}</button>
                  <button className={"btn sm" + (r.my_vote ? " on-vote" : "")} onClick={() => vote(r)} aria-pressed={r.my_vote}><Icon name="star" size={14} /> Helpful{r.votes ? ` · ${r.votes}` : ""}</button>
                  {r.uploader === me
                    ? <button className="btn sm ghost" onClick={() => del(r)} aria-label="Delete"><Icon name="trash" size={14} /></button>
                    : <button className="btn sm ghost" onClick={() => setReport({ type: "resource", id: r.id })} aria-label="Report"><Icon name="flag" size={14} /></button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <ShareResource open={share} onClose={() => setShare(false)} school={school} dept={myDept} me={me} onDone={() => { setShare(false); load(); onChanged(); }} />
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </div>
  );
}

function ShareResource({ open, onClose, school, dept, me, onDone }: { open: boolean; onClose: () => void; school: string; dept: string; me: string; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState("past_question");
  const [sess, setSess] = useState("");
  const [department, setDepartment] = useState(dept);
  const [mode, setMode] = useState<"file" | "link">("file");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) setDepartment(dept); }, [open, dept]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "file" && !file) return toast("Choose a file", "err");
    if (mode === "file" && file && file.size > 15 * 1024 * 1024) return toast("That file is over 15 MB. Share a Google Drive link instead.", "err");
    if (mode === "link" && !/^https:\/\//.test(url.trim())) return toast("Paste a link that starts with https://", "err");
    setBusy(true);
    let path: string | null = null;
    try {
      if (mode === "file" && file) {
        const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
        path = `${me}/${Date.now()}-${safe}`;
        const { error } = await supabase.storage.from("resources").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (error) throw new Error(/mime|type/i.test(error.message) ? "That file type isn't allowed. Use PDF, Word, PowerPoint, Excel or a photo." : error.message);
      }
      await rpc("add_resource", { _school: school, _department: department || null, _course_code: code || null, _title: title, _kind: kind, _session: sess || null,
        _file_path: path, _file_name: file?.name || null, _file_mime: file?.type || null, _file_size: file?.size || null, _url: mode === "link" ? url.trim() : null });
      toast("Shared. Thank you!", "ok");
      setTitle(""); setCode(""); setSess(""); setFile(null); setUrl("");
      onDone();
    } catch (err) {
      if (path) await supabase.storage.from("resources").remove([path]).catch(() => {});
      toast(errText(err), "err");
    }
    setBusy(false);
  }
  return (
    <Sheet open={open} title="Share notes or past questions" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="seg full" role="radiogroup" aria-label="What are you sharing">
          {RES_KINDS.slice(0, 4).map((k) => <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={kind === k.id ? "on" : ""} onClick={() => setKind(k.id)}>{k.icon} {k.label}</button>)}
        </div>
        <label className="field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. CSC 201 past questions 2019–2023" maxLength={120} required /></label>
        <div className="row gap">
          <label className="field grow"><span>Course code <span className="opt-pill">Optional</span></span><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CSC 201" maxLength={16} /></label>
          <label className="field grow"><span>Session <span className="opt-pill">Optional</span></span><input value={sess} onChange={(e) => setSess(e.target.value)} placeholder="2023/2024" maxLength={20} /></label>
        </div>
        <Picker label="Department" title="Which department is it for?" value={department} onChange={setDepartment} groups={deptGroups(facultyOf(dept))} placeholder="Choose a department (optional)" />
        <div className="seg full" role="radiogroup" aria-label="File or link">
          <button type="button" role="radio" aria-checked={mode === "file"} className={mode === "file" ? "on" : ""} onClick={() => setMode("file")}><Icon name="file" size={14} /> Upload a file</button>
          <button type="button" role="radio" aria-checked={mode === "link"} className={mode === "link" ? "on" : ""} onClick={() => setMode("link")}><Icon name="link" size={14} /> Paste a link</button>
        </div>
        {mode === "file" ? (
          <div className="stack-xs">
            <input ref={ref} type="file" hidden accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <button type="button" className="btn block" onClick={() => ref.current?.click()}><Icon name="clip" size={16} /> {file ? `${file.name} · ${fileSize(file.size)}` : "Choose a PDF, Word, PowerPoint or photo"}</button>
            <small className="muted">Up to 15 MB. Only share things you're allowed to share.</small>
          </div>
        ) : (
          <label className="field"><span>Link</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/…" inputMode="url" /><small className="muted">Google Drive, Dropbox or any https link. Make sure the link is set so anyone can view it.</small></label>
        )}
        <button className="btn primary block" disabled={busy}>{busy ? "Sharing…" : "Share with " + (department || school)}</button>
      </form>
    </Sheet>
  );
}

/* ---------- ideas ---------- */
function Ideas({ school, me }: { school: string; me: string }) {
  const [sort, setSort] = useState<"top" | "new">("top");
  const [tag, setTag] = useState<string | null>(null);
  const [rows, setRows] = useState<Idea[] | null>(null);
  const [err, setErr] = useState("");
  const [add, setAdd] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [report, setReport] = useState<{ type: "idea"; id: string } | null>(null);
  const load = useCallback(async () => {
    setErr("");
    try { setRows(await rpc<Idea[]>("campus_ideas", { _school: school, _sort: sort, _tag: tag })); } catch (e) { setErr(errText(e)); }
  }, [school, sort, tag]);
  useEffect(() => { load(); }, [load]);
  async function vote(i: Idea) {
    setRows((rs) => rs?.map((x) => x.id === i.id ? { ...x, my_vote: !x.my_vote, votes: x.votes + (x.my_vote ? -1 : 1) } : x) || rs);
    try { await rpc("vote_idea", { _id: i.id, _on: !i.my_vote }); } catch (e) { toast(errText(e), "err"); load(); }
  }
  async function del(i: Idea) {
    if (!confirm("Delete your idea?")) return;
    try { await rpc("delete_idea", { _id: i.id }); setRows((rs) => rs?.filter((x) => x.id !== i.id) || rs); } catch (e) { toast(errText(e), "err"); }
  }
  const current = useMemo(() => rows?.find((r) => r.id === openId) || null, [rows, openId]);
  return (
    <div className="stack">
      <div className="idea-intro card">
        <span className="tile t-orange"><Icon name="sparkle" size={18} /></span>
        <span className="grow"><strong>Got an idea for campus?</strong><small className="muted">A hostel fix, a study group, a business, an event, or something Porthio should build. Share it, and the best ones rise to the top.</small></span>
        <button className="btn primary sm" onClick={() => setAdd(true)}>Share idea</button>
      </div>
      <div className="chips">
        <button className={"chip" + (sort === "top" ? " on" : "")} onClick={() => setSort("top")}>Top</button>
        <button className={"chip" + (sort === "new" ? " on" : "")} onClick={() => setSort("new")}>New</button>
        <span className="chip-sep" />
        {IDEA_TAGS.map((t) => <button key={t.id} className={"chip" + (tag === t.id ? " on" : "")} onClick={() => setTag(tag === t.id ? null : t.id)}>{t.label}</button>)}
      </div>
      {err && <ErrorBox error={err} onRetry={load} />}
      {!rows && !err && <Spinner />}
      {rows && rows.length === 0 && <Empty title="No ideas yet" text="Start it off. What would make life on campus better?" action={<button className="btn primary" onClick={() => setAdd(true)}>Share the first idea</button>} />}
      <div className="idea-list">
        {rows?.map((i) => (
          <div key={i.id} className="idea-card">
            <button className={"idea-vote" + (i.my_vote ? " on" : "")} onClick={() => vote(i)} aria-pressed={i.my_vote} aria-label={i.my_vote ? "Remove your vote" : "Vote for this idea"}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 5l7 8H5z" /></svg>
              <b>{i.votes}</b>
            </button>
            <button className="grow idea-main" onClick={() => setOpenId(i.id)}>
              <strong>{i.title}</strong>
              {i.body && <span className="idea-body">{i.body}</span>}
              <small className="muted">{IDEA_TAGS.find((t) => t.id === i.tag)?.label} · {i.author_name} · {ago(i.created_at)} ago · <Icon name="chat" size={12} /> {i.comments}</small>
            </button>
            {i.author === me
              ? <button className="icon-btn" onClick={() => del(i)} aria-label="Delete idea"><Icon name="trash" size={16} /></button>
              : <button className="icon-btn" onClick={() => setReport({ type: "idea", id: i.id })} aria-label="Report idea"><Icon name="flag" size={16} /></button>}
          </div>
        ))}
      </div>
      <AddIdea open={add} school={school} onClose={() => setAdd(false)} onDone={() => { setAdd(false); setSort("new"); load(); }} />
      <IdeaThread idea={current} onClose={() => setOpenId(null)} onComment={() => setRows((rs) => rs?.map((x) => x.id === openId ? { ...x, comments: x.comments + 1 } : x) || rs)} />
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </div>
  );
}

function AddIdea({ open, school, onClose, onDone }: { open: boolean; school: string; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tag, setTag] = useState("campus");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await rpc("add_idea", { _school: tag === "porthio" ? null : school, _title: title, _body: body || null, _tag: tag }); setTitle(""); setBody(""); toast("Idea shared", "ok"); onDone(); }
    catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={open} title="Share an idea" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>Your idea in one line</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Weekend study group for 200L maths" maxLength={120} required /></label>
        <label className="field"><span>More detail <span className="opt-pill">Optional</span></span><textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="What problem does it solve? Who is it for?" /></label>
        <div className="chips">{IDEA_TAGS.map((t) => <button type="button" key={t.id} className={"chip" + (tag === t.id ? " on" : "")} onClick={() => setTag(t.id)}>{t.label}</button>)}</div>
        <small className="muted">{tag === "porthio" ? "Ideas for Porthio show to everyone on Porthio." : `Shows to people at ${school}.`}</small>
        <button className="btn primary block" disabled={busy}>{busy ? "Sharing…" : "Share idea"}</button>
      </form>
    </Sheet>
  );
}

type Comment = { id: number; body: string; created_at: string; author: string; author_name: string; author_avatar: string | null };
function IdeaThread({ idea, onClose, onComment }: { idea: Idea | null; onClose: () => void; onComment: () => void }) {
  const [rows, setRows] = useState<Comment[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { if (idea) rpc<Comment[]>("idea_thread", { _id: idea.id }).then(setRows).catch(() => setRows([])); }, [idea]);
  useEffect(() => { setRows(null); load(); }, [load]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!idea || !text.trim()) return;
    setBusy(true);
    try { await rpc("add_idea_comment", { _id: idea.id, _body: text }); setText(""); onComment(); load(); } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={!!idea} title="Idea" onClose={onClose}>
      {idea && <div className="stack">
        <div>
          <h3 style={{ margin: "0 0 6px" }}>{idea.title}</h3>
          {idea.body && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{idea.body}</p>}
          <small className="muted">{idea.author_name} · {ago(idea.created_at)} ago · {idea.votes} {idea.votes === 1 ? "vote" : "votes"}</small>
        </div>
        <div className="idea-thread">
          {!rows && <Spinner />}
          {rows?.length === 0 && <p className="muted small">No comments yet. Add the first one.</p>}
          {rows?.map((c) => (
            <div key={c.id} className="it-row">
              <Avatar name={c.author_name} seed={c.author} path={c.author_avatar} size={30} />
              <span className="grow"><strong>{c.author_name}</strong> <small className="muted">{ago(c.created_at)}</small><span className="block">{c.body}</span></span>
            </div>
          ))}
        </div>
        <form className="row gap" onSubmit={send}>
          <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment" maxLength={500} aria-label="Comment" />
          <button className="btn primary" disabled={busy || !text.trim()}><Icon name="send" size={16} /></button>
        </form>
      </div>}
    </Sheet>
  );
}

/* ---------- departments ---------- */
function groupByFaculty(ds: Overview["departments"]) {
  const m = new Map<string, Overview["departments"]>();
  ds.forEach((d) => { const f = facultyOf(d.name) || "Other departments"; m.set(f, [...(m.get(f) || []), d]); });
  return [...m.entries()].sort((a, b) => (a[0] === "Other departments" ? 1 : b[0] === "Other departments" ? -1 : a[0].localeCompare(b[0])));
}
function Departments({ ov, myDept, pick }: { ov: Overview | null; myDept: string; pick: (d: string) => void }) {
  if (!ov) return <Spinner />;
  return (
    <div className="stack">
      <p className="muted small">Departments people at your school have joined. Tap one to see its notes and past questions.</p>
      {ov.departments.length === 0 && <Empty title="No departments yet" text="Add your department in Change (top right) so classmates can find what you share." />}
      {groupByFaculty(ov.departments).map(([fac, list]) => <div className="menu" key={fac}>
        <small className="menu-label">{fac}</small>
        {list.map((d) => (
          <button key={d.name} className="menu-row" onClick={() => pick(d.name)}>
            <span className="tile t-blue"><Icon name="book" size={18} /></span>
            <span className="grow"><strong>{d.name}{d.name.toLowerCase() === myDept.toLowerCase() ? " · yours" : ""}</strong><small className="muted">{d.students} {d.students === 1 ? "student" : "students"} · {d.resources} {d.resources === 1 ? "resource" : "resources"}</small></span>
            <Icon name="chevron" size={16} />
          </button>
        ))}
      </div>)}
      <Link to="/explore" className="card row gap campus-explore">
        <span className="tile t-purple"><Icon name="compass" size={18} /></span>
        <span className="grow"><strong>Find your department or hall community</strong><small className="muted">Or start one for your class: Create → New community</small></span>
        <Icon name="chevron" size={16} />
      </Link>
    </div>
  );
}
