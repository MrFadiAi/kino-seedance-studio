import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const instrument = Instrument_Serif({
  variable: "--font-instrument",
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
});

const DESCRIPTION =
  "Brief the AI director in chat, screen every take on the canvas, and cut the reel in the edit dock — a full film studio powered by Seedance.";

export const metadata: Metadata = {
  title: {
    default: "KINO — Seedance Studio",
    template: "%s · KINO",
  },
  description: DESCRIPTION,
  applicationName: "KINO Seedance Studio",
  openGraph: {
    title: "KINO — Seedance Studio",
    description: DESCRIPTION,
    siteName: "KINO Seedance Studio",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "KINO — Seedance Studio",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "KINO — Seedance Studio",
    description: DESCRIPTION,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0908",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className={`${geist.variable} ${geistMono.variable} ${instrument.variable} font-sans antialiased`}
      >
        {children}
        <div className="grain" aria-hidden />
      </body>
    </html>
  );
}
