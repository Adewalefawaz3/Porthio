// Categories for events and communities, each with its own look for cards without a poster.
export type Cat = { id: string; label: string; icon: string; grad: string };

export const EVENT_CATS: Cat[] = [
  { id: "music", label: "Music & concerts", icon: "🎵", grad: "linear-gradient(135deg,#7C3AED,#EC4899)" },
  { id: "party", label: "Parties & nightlife", icon: "🪩", grad: "linear-gradient(135deg,#9D174D,#F472B6)" },
  { id: "food", label: "Food & drinks", icon: "🍔", grad: "linear-gradient(135deg,#C2410C,#FDBA74)" },
  { id: "arts", label: "Arts & culture", icon: "🎨", grad: "linear-gradient(135deg,#0E7490,#A78BFA)" },
  { id: "campus", label: "Campus & education", icon: "🎓", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" },
  { id: "business", label: "Business & networking", icon: "💼", grad: "linear-gradient(135deg,#0F766E,#22C55E)" },
  { id: "tech", label: "Technology", icon: "💻", grad: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
  { id: "fashion", label: "Fashion & beauty", icon: "👗", grad: "linear-gradient(135deg,#DB2777,#F9A8D4)" },
  { id: "sports", label: "Sports & fitness", icon: "⚽", grad: "linear-gradient(135deg,#15803D,#84CC16)" },
  { id: "gaming", label: "Gaming", icon: "🎮", grad: "linear-gradient(135deg,#4C1D95,#8B5CF6)" },
  { id: "health", label: "Health & wellness", icon: "🌿", grad: "linear-gradient(135deg,#166534,#4ADE80)" },
  { id: "faith", label: "Faith & fellowship", icon: "🙏", grad: "linear-gradient(135deg,#B45309,#F59E0B)" },
  { id: "conference", label: "Conferences & workshops", icon: "🎤", grad: "linear-gradient(135deg,#BE123C,#FB7185)" },
  { id: "community", label: "Community & charity", icon: "🤝", grad: "linear-gradient(135deg,#0F766E,#14B8A6)" },
  { id: "other", label: "Other", icon: "✨", grad: "linear-gradient(135deg,#374151,#6B7280)" },
];
const EVENT_DEFAULT: Cat = { id: "", label: "Event", icon: "🎟️", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" };

export type GCat = Cat & { section: string };
// Communities and groups are for anyone: friends, work, faith, creators, local areas... campus is one option among many.
export const GROUP_CATS: GCat[] = [
  { section: "People", id: "friends", label: "Friends & hangouts", icon: "👋", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" },
  { section: "People", id: "family", label: "Family", icon: "🏡", grad: "linear-gradient(135deg,#B45309,#F59E0B)" },
  { section: "People", id: "local", label: "Neighbourhood & city", icon: "📍", grad: "linear-gradient(135deg,#0F766E,#22C55E)" },
  { section: "People", id: "faith", label: "Faith & fellowship", icon: "🙏", grad: "linear-gradient(135deg,#B45309,#F59E0B)" },
  { section: "Work & money", id: "business", label: "Business & sellers", icon: "🛍️", grad: "linear-gradient(135deg,#334155,#64748B)" },
  { section: "Work & money", id: "work", label: "Work & careers", icon: "💼", grad: "linear-gradient(135deg,#1E3A8A,#3B82F6)" },
  { section: "Work & money", id: "finance", label: "Money, crypto & investing", icon: "📈", grad: "linear-gradient(135deg,#065F46,#10B981)" },
  { section: "Work & money", id: "tech", label: "Tech & builders", icon: "💻", grad: "linear-gradient(135deg,#0369A1,#38BDF8)" },
  { section: "Work & money", id: "creators", label: "Creators & content", icon: "🎬", grad: "linear-gradient(135deg,#9D174D,#F472B6)" },
  { section: "Interests", id: "entertainment", label: "Music & entertainment", icon: "🎵", grad: "linear-gradient(135deg,#BE123C,#FB7185)" },
  { section: "Interests", id: "sports", label: "Sports & fitness", icon: "⚽", grad: "linear-gradient(135deg,#15803D,#84CC16)" },
  { section: "Interests", id: "gaming", label: "Gaming", icon: "🎮", grad: "linear-gradient(135deg,#4C1D95,#8B5CF6)" },
  { section: "Interests", id: "fashion", label: "Fashion & beauty", icon: "👗", grad: "linear-gradient(135deg,#DB2777,#F9A8D4)" },
  { section: "Interests", id: "food", label: "Food & cooking", icon: "🍲", grad: "linear-gradient(135deg,#C2410C,#FDBA74)" },
  { section: "Interests", id: "health", label: "Health & wellness", icon: "🌿", grad: "linear-gradient(135deg,#166534,#4ADE80)" },
  { section: "Interests", id: "travel", label: "Travel", icon: "✈️", grad: "linear-gradient(135deg,#0E7490,#67E8F9)" },
  { section: "Interests", id: "news", label: "News & discussion", icon: "🗞️", grad: "linear-gradient(135deg,#374151,#9CA3AF)" },
  { section: "Learning", id: "learning", label: "Learning & skills", icon: "🧠", grad: "linear-gradient(135deg,#6D28D9,#A78BFA)" },
  { section: "Learning", id: "campus", label: "School & campus", icon: "🎓", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" },
  { section: "Learning", id: "department", label: "Class & department", icon: "📚", grad: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
  { section: "Learning", id: "hostel", label: "Hostel & housing", icon: "🏠", grad: "linear-gradient(135deg,#0F766E,#22C55E)" },
  { section: "Learning", id: "club", label: "Clubs & associations", icon: "🎭", grad: "linear-gradient(135deg,#7C3AED,#EC4899)" },
  { section: "Other", id: "other", label: "Something else", icon: "✨", grad: "linear-gradient(135deg,#374151,#6B7280)" },
];
export const GROUP_CAT_SECTIONS = [...new Set(GROUP_CATS.map((c) => c.section))];

export const eventCat = (id?: string | null) => EVENT_CATS.find((c) => c.id === id) || EVENT_DEFAULT;
export const groupCat = (id?: string | null) => GROUP_CATS.find((c) => c.id === id) || null;
