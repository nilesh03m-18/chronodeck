import type { Metadata } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { getSiteMetadataBase, SITE_NAME } from "@/lib/siteConfig";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const DEFAULT_TITLE = "ChronoDeck MK-I // Tactile 3D Hardware Synthesizer";
const DEFAULT_DESCRIPTION =
  "Tactile 3D browser hardware synthesizer & 4-player multiplayer jam room inspired by Braun and Teenage Engineering — procedural PBR aluminum, custom AudioWorklet poly-synth, 6-track analog drums, 16-step sequencer, 4-track tape looper, and lossless .WAV export.";

export const metadata: Metadata = {
  metadataBase: getSiteMetadataBase(),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | ChronoDeck MK-I",
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "ChronoDeck",
    "3D synthesizer",
    "Web Audio",
    "AudioWorklet",
    "React Three Fiber",
    "Three.js",
    "multiplayer jam room",
    "step sequencer",
    "drum machine",
    "Braun",
    "Teenage Engineering",
  ],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <body className="h-screen w-screen overflow-hidden bg-[#E7EAF0] font-sans text-[#15171B] antialiased selection:bg-[#FF5500] selection:text-white">
        {children}
      </body>
    </html>
  );
}
