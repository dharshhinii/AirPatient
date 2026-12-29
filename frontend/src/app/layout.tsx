import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AirPatient XR — AI-Powered Virtual Patient Simulation | AirBrain",
  description:
    "Interactive MBBS clinical consultation platform unifying real-time AI voice/text simulation, 3D viseme lip-sync, Mobile AR, VR, and hybrid AI assessment.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="min-h-screen bg-[var(--ab-bg)] font-[family-name:var(--font-inter)] text-[var(--ab-text)] antialiased">
        {children}
      </body>
    </html>
  );
}
