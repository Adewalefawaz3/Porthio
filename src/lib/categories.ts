// Categories for events and communities, each with its own look for cards without a poster.
export type Cat = { id: string; label: string; icon: string; grad: string };

export const EVENT_CATS: Cat[] = [
  { id: "campus", label: "Campus & education", icon: "🎓", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" },
  { id: "music", label: "Music & entertainment", icon: "🎵", grad: "linear-gradient(135deg,#7C3AED,#EC4899)" },
  { id: "business", label: "Business & networking", icon: "💼", grad: "linear-gradient(135deg,#0F766E,#22C55E)" },
  { id: "tech", label: "Technology", icon: "💻", grad: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
  { id: "sports", label: "Sports", icon: "⚽", grad: "linear-gradient(135deg,#15803D,#84CC16)" },
  { id: "faith", label: "Religious & social", icon: "🤝", grad: "linear-gradient(135deg,#B45309,#F59E0B)" },
  { id: "conference", label: "Conferences & workshops", icon: "🎤", grad: "linear-gradient(135deg,#BE123C,#FB7185)" },
  { id: "other", label: "Other", icon: "✨", grad: "linear-gradient(135deg,#374151,#6B7280)" },
];

export const GROUP_CATS: Cat[] = [
  { id: "campus", label: "University & campus", icon: "🎓", grad: "linear-gradient(135deg,#FF5A1F,#FF9E1F)" },
  { id: "department", label: "Department & class", icon: "📚", grad: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
  { id: "hostel", label: "Hostel & housing", icon: "🏠", grad: "linear-gradient(135deg,#0F766E,#22C55E)" },
  { id: "club", label: "Clubs & associations", icon: "🎭", grad: "linear-gradient(135deg,#7C3AED,#EC4899)" },
  { id: "faith", label: "Faith & fellowship", icon: "🙏", grad: "linear-gradient(135deg,#B45309,#F59E0B)" },
  { id: "business", label: "Business & careers", icon: "💼", grad: "linear-gradient(135deg,#334155,#64748B)" },
  { id: "tech", label: "Tech & builders", icon: "💻", grad: "linear-gradient(135deg,#0369A1,#38BDF8)" },
  { id: "sports", label: "Sports & fitness", icon: "⚽", grad: "linear-gradient(135deg,#15803D,#84CC16)" },
  { id: "entertainment", label: "Music & entertainment", icon: "🎵", grad: "linear-gradient(135deg,#BE123C,#FB7185)" },
  { id: "other", label: "Other", icon: "✨", grad: "linear-gradient(135deg,#374151,#6B7280)" },
];

export const eventCat = (id?: string | null) => EVENT_CATS.find((c) => c.id === id) || EVENT_CATS[0];
export const groupCat = (id?: string | null) => GROUP_CATS.find((c) => c.id === id) || null;
