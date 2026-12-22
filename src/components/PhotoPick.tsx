import { useEffect, useRef, useState } from "react";
import { Avatar, Icon, toast } from "./ui";
import { squareAvatar } from "../lib/image";
import { supabase, rpc, errText } from "../lib/supabase";

/** Round photo picker used when creating a group or community. Holds the cropped photo until the space exists. */
export function PhotoPick({ name, blob, onPick }: { name: string; blob: Blob | null; onPick: (b: Blob | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast("Pick a photo", "err");
    try { onPick(await squareAvatar(f, 512)); } catch (err) { toast(errText(err), "err"); }
  }
  return (
    <div className="photo-pick">
      <button type="button" className="ng-avatar pp-btn" onClick={() => ref.current?.click()} aria-label={blob ? "Change photo" : "Add a photo"}>
        {url ? <img className="avatar pp-img" src={url} alt="" width={84} height={84} /> : name.trim() ? <Avatar name={name} seed={name} size={84} /> : <span className="pp-empty-av"><Icon name="camera" size={30} /></span>}
        <span className="pp-cam"><Icon name="camera" size={16} /></span>
      </button>
      {blob ? <button type="button" className="link small" onClick={() => onPick(null)}>Remove photo</button>
        : <button type="button" className="link small" onClick={() => ref.current?.click()}>Add photo</button>}
      <input ref={ref} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={pick} />
    </div>
  );
}

/** Upload the picked photo after the group/community is created. Never blocks creation if it fails. */
export async function uploadSpacePhoto(kind: "group" | "community", id: string, blob: Blob) {
  try {
    const path = `${id}/${kind}-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
    if (error) throw error;
    if (kind === "group") await rpc("update_group", { _group: id, _avatar_path: path });
    else await rpc("update_community", { _id: id, _avatar_path: path });
  } catch (err) {
    toast("Created, but the photo didn't upload. Add it again from settings. (" + errText(err) + ")", "err");
  }
}
