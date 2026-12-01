import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./gravity.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Next-Gen Single-Stock Institutional Terminal",
  description:
    "Ticker-agnostic institutional equity research, live SOTP valuation floor, local BSM/GEX/Vanna/Charm quant engine, 3D Market Gravity Engine, and options strategy workbench.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark h-full antialiased`}>
      <body className="min-h-full bg-[#050608] text-[#F3F4F6] flex flex-col selection:bg-amber-500/30 selection:text-amber-100">
        {children}
      </body>
    </html>
  );
}
