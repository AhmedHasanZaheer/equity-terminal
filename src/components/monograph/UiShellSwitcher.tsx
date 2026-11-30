"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { TerminalApp } from "../TerminalApp";
import { MonographApp } from "./MonographApp";

type UiShell = "v4" | "v3";

export function UiShellSwitcher() {
  const [shell, setShell] = useState<UiShell>("v4");
  const [hydrated, setHydrated] = useState(false);

  // Refinement #2: Read query param via window.location.search inside useEffect so static prerendering never bails out.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("ui")?.toLowerCase();
      if (q === "v3" || q === "v4") {
        setShell(q);
        window.localStorage.setItem("equity-terminal:ui-shell", q);
      } else {
        const saved = window.localStorage.getItem("equity-terminal:ui-shell");
        if (saved === "v3" || saved === "v4") {
          setShell(saved);
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  const switchShell = (target: UiShell) => {
    setShell(target);
    try {
      window.localStorage.setItem("equity-terminal:ui-shell", target);
      const url = new URL(window.location.href);
      url.searchParams.set("ui", target);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore URL/storage errors
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#F6F4EF] text-[#141517] flex items-center justify-center text-xs font-mono">
        Loading MONOGRAPH OS...
      </div>
    );
  }

  if (shell === "v3") {
    return (
      <>
        <TerminalApp />
        <button
          type="button"
          data-testid="switch-to-v4"
          onClick={() => switchShell("v4")}
          title="Switch back to v4.0 Monograph OS"
          className="fixed bottom-3 right-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-amber-500/45 bg-[#111317]/95 px-3 py-1.5 text-[11px] font-mono text-amber-300 shadow-lg backdrop-blur-md hover:border-amber-400 cursor-pointer"
        >
          <ArrowLeftRight className="h-3 w-3 shrink-0" />
          <span>v3 Classic ⇄ v4 Monograph</span>
        </button>
      </>
    );
  }

  return <MonographApp onSwitchToV3={() => switchShell("v3")} />;
}
