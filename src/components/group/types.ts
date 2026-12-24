export type Member = { user_id: string; display_name: string; school: string | null; role: "owner" | "admin" | "member"; joined_at: string; avatar_path?: string | null };
export type Group = {
  id: string; name: string; description: string | null; owner_id: string; join_mode: "auto" | "approval"; joining_paused: boolean;
  posting: "everyone" | "admins"; slow_mode_s: number; invite_code: string; created_at: string; avatar_path?: string | null; visibility?: "private" | "public"; category?: string | null; community_id?: string | null; room_access?: "open" | "private"; is_direct?: boolean;
};
export type Msg = {
  id: number; group_id: string; user_id: string; client_id: string; kind: "text" | "announcement" | "voice" | "file" | "poll"; poll_id?: string | null;
  body: string | null; file_path: string | null; file_name: string | null; file_mime: string | null; file_size: number | null;
  duration_ms: number | null; pinned_at: string | null; created_at: string; deleted_at: string | null; reply_to?: number | null;
};
export type Peer = { id: string; display_name: string; username: string | null; avatar_path: string | null };
export type Ctx = { peer?: Peer | null; group: Group; me: string; myRole: Member["role"]; isAdmin: boolean; members: Map<string, Member>; reloadMembers: () => void };
