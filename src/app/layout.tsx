import type { Metadata, Viewport } from "next";
import {
  Cormorant_Garamond, DM_Sans, Fraunces, IBM_Plex_Mono, Instrument_Serif, Inter, JetBrains_Mono, Manrope, Playfair_Display, Space_Grotesk, Syne, Unbounded,
} from "next/font/google";
import { Providers } from "@/components/providers";
import { NATIVE_BOOT_SCRIPT } from "@/lib/client/native";
import "./globals.css";

// Every font in catalog FONTS, exposed under its cssVar. Inter doubles as the UI face.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"], display: "swap", preload: false });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], display: "swap", preload: false });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], display: "swap", preload: false });
const syne = Syne({ variable: "--font-syne", subsets: ["latin"], display: "swap", preload: false });
const unbounded = Unbounded({ variable: "--font-unbounded", subsets: ["latin"], display: "swap", preload: false });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"], display: "swap", preload: false });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], display: "swap", preload: false });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], display: "swap", preload: false });
const cormorant = Cormorant_Garamond({ variable: "--font-cormorant", subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap", preload: false });
const ibmPlexMono = IBM_Plex_Mono({ variable: "--font-ibm-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"], display: "swap", preload: false });

const fontVars = [inter, manrope, dmSans, spaceGrotesk, syne, unbounded, instrumentSerif, fraunces, playfair, cormorant, jetbrainsMono, ibmPlexMono].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: { default: "Pocket Cards", template: "%s · Pocket Cards" },
  description: "Design a business card that moves, share it with a link or QR, and keep everyone you meet in one holder.",
  applicationName: "Pocket Cards",
};

export const viewport: Viewport = {
  themeColor: "#050506",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fontVars} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Android app: tag the document before first paint (see src/lib/client/native.ts). */}
        <script dangerouslySetInnerHTML={{ __html: NATIVE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
