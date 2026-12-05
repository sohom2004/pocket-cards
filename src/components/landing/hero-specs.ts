import type { CardSpec } from "@/lib/types";

/** Cards may use any colour — only the app chrome is restricted to the dark, neutral palette. */
/** Showpiece cards used on the landing hero and auth screens. */
export const HERO_SPECS: CardSpec[] = [
  {
    version: 1, format: "credit", orientation: "landscape", layout: "classic", typography: "swiss",
    palette: { background: "#0b0b0d", surface: "#1d1c1a", ink: "#f4efe6", muted: "#a39e94", accent: "#d8c3a0", accent2: "#8c7a5b" },
    background: { effect: "sapphire", intensity: 0.7 }, animation: "parallax", finish: "chamfer",
    content: { name: "Avery Laurent", title: "Principal Designer", company: "Laurent Studio", tagline: "Quiet design for loud ideas.", email: "avery@laurent.studio", phone: "+1 415 555 0142", website: "laurent.studio", socials: [] },
    back: { enabled: true, style: "qr" },
  },
  {
    version: 1, format: "credit", orientation: "landscape", layout: "stacked", typography: "editorial",
    palette: { background: "#d5d8dc", surface: "#f2f3f5", ink: "#15171a", muted: "#555b63", accent: "#2f3a4a", accent2: "#9aa3ad" },
    background: { effect: "titanium", intensity: 0.75 }, animation: "tilt", finish: "spot-gloss",
    content: { name: "Mara Okonjo", title: "Managing Partner", company: "Okonjo & Vale", email: "mara@okonjovale.com", phone: "+44 20 7946 0321", website: "okonjovale.com", socials: [] },
    back: { enabled: true, style: "logo" },
  },
  {
    version: 1, format: "credit", orientation: "landscape", layout: "monogram", typography: "luxe",
    palette: { background: "#7a1024", surface: "#b3203c", ink: "#fff3ee", muted: "#f3c1bc", accent: "#ffd9a8", accent2: "#4d0916" },
    background: { effect: "silk", intensity: 0.7 }, animation: "magnetic", finish: "foil",
    content: { name: "Inès Marchetti", title: "Creative Director", company: "Maison Seize", email: "ines@maisonseize.fr", website: "maisonseize.fr", socials: [] },
    back: { enabled: true, style: "text", text: "Maison Seize" },
  },
  {
    version: 1, format: "credit", orientation: "landscape", layout: "centered", typography: "technical",
    palette: { background: "#0b2a8f", surface: "#1845d6", ink: "#f5f8ff", muted: "#b9c8f7", accent: "#ffd34d", accent2: "#5fd0ff" },
    background: { effect: "halo", intensity: 0.8 }, animation: "breathe", finish: "glass-edge",
    content: { name: "Tomas Reyes", title: "Wealth Advisor", company: "Harbor & Brass", email: "tomas@harborbrass.com", phone: "+1 212 555 0188", website: "harborbrass.com", socials: [] },
    back: { enabled: true, style: "qr" },
  },
];
