import type { Metadata } from "next";
import { Jost } from "next/font/google";
import "./globals.css";

// Downloaded at build time and self-hosted; no runtime request to Google.
const jost = Jost({
  variable: "--font-jost",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Initial Feaso",
  description: "Development feasibility platform for NSW — JAC Projects",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-AU" className={`${jost.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-cream text-olive font-sans">
        {children}
      </body>
    </html>
  );
}
