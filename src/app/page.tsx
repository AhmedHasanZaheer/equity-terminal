import React, { Suspense } from "react";
import { TerminalApp } from "@/components/TerminalApp";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#080B11] flex items-center justify-center text-xs font-mono text-cyan-300">
          Loading Institutional Terminal...
        </div>
      }
    >
      <TerminalApp />
    </Suspense>
  );
}
