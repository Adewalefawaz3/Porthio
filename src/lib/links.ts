// Social links on a profile. Stored as handles (not full URLs) so they stay short and safe to render.
export type LinkKind = "instagram" | "x" | "tiktok" | "linkedin" | "website";
export type Links = Partial<Record<LinkKind, string>>;

export const LINK_KINDS: { id: LinkKind; label: string; placeholder: string; url: (v: string) => string }[] = [
  { id: "instagram", label: "Instagram", placeholder: "username", url: (v) => `https://instagram.com/${v}` },
  { id: "x", label: "X (Twitter)", placeholder: "username", url: (v) => `https://x.com/${v}` },
  { id: "tiktok", label: "TikTok", placeholder: "username", url: (v) => `https://www.tiktok.com/@${v}` },
  { id: "linkedin", label: "LinkedIn", placeholder: "your-name", url: (v) => `https://www.linkedin.com/in/${v}` },
  { id: "website", label: "Website", placeholder: "yoursite.com", url: (v) => `https://${v}` },
];

/** Turns whatever people paste (full links, @handles) into a clean handle, or "" if it isn't usable. */
export function cleanLink(kind: LinkKind, raw: string): string {
  let v = raw.trim();
  if (!v) return "";
  if (kind === "website") {
    v = v.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}(\/[\w\-./?=&%#]*)?$/i.test(v) ? v.slice(0, 100) : "";
  }
  v = v.replace(/^https?:\/\/(www\.)?[^/]+\/(in\/)?/i, "").replace(/^@/, "").split(/[/?#]/)[0];
  return /^[\w.\-]{1,40}$/.test(v) ? v : "";
}

export function linkList(links?: Links | null) {
  return LINK_KINDS.filter((k) => links && links[k.id]).map((k) => ({ ...k, value: links![k.id]!, href: k.url(links![k.id]!) }));
}
