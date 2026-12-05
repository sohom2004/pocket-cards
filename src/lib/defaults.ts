import type { CardContent, CardSpec } from "./types";

export const SAMPLE_CONTENT: CardContent = {
  name: "Avery Laurent",
  title: "Principal Designer",
  company: "Laurent Studio",
  tagline: "Quiet design for loud ideas.",
  email: "avery@laurent.studio",
  phone: "+1 415 555 0142",
  website: "laurent.studio",
  socials: [{ platform: "linkedin", url: "https://linkedin.com/in/averylaurent" }],
};

export const DEFAULT_SPEC: CardSpec = {
  version: 1,
  format: "credit",
  orientation: "landscape",
  layout: "classic",
  typography: "swiss",
  palette: {
    background: "#0b0b0d",
    surface: "#1a1917",
    ink: "#f4efe6",
    muted: "#a39e94",
    accent: "#d8c3a0",
    accent2: "#8c7a5b",
  },
  background: { effect: "mesh", intensity: 0.6 },
  animation: "tilt",
  finish: "glass-edge",
  content: SAMPLE_CONTENT,
  back: { enabled: true, style: "qr" },
};
