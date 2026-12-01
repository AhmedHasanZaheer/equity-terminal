"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { TerminalApp } from "../TerminalApp";
import { MonographApp } from "./MonographApp";
import { ShowroomRoot } from "../showroom/ShowroomRoot";
import type { ShowroomUiId } from "../showroom/shared/DeepAnalyticsDrawer";

type UiShell = "desk" | "gravity" | "dossier" | "v3" | "v4";

const SHOWROOM_BUTTONS: Array<{ id: ShowroomUiId; label: string }> = [
  { id: "desk", label: "Desk" },
  { id: "gravity", label: "Gravity" },
  { id: "dossier", label: "Dossier" },
  { id: "v3", label: "v3" },
];

export function UiShellSwitcher() {
  const [shell, setShell] = useState<UiShell>("desk");
  const [hydrated, setHydrated] = useState(false);

  // Read ?ui=... inside useEffect so Next.js static prerendering never bails out.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("ui")?.toLowerCase();
      if (q === "desk" || q === "gravity" || q === "dossier" || q === "v3" || q === "v4") {
        setShell(q);
        window.localStorage.setItem("equity-terminal:showroom-ui", q);
      } else {
        const saved = window.localStorage.getItem("equity-terminal:showroom-ui");
        if (saved === "desk" || saved === "gravity" || saved === "dossier" || saved === "v3" || saved === "v4") {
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
      window.localStorage.setItem("equity-terminal:showroom-ui", target);
      const url = new URL(window.location.href);
      url.searchParams.set("ui", target);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore URL/storage errors
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-gray-300 flex items-center justify-center text-xs font-mono">
        Loading Showroom UI...
      </div>
    );
  }

  if (shell === "v4") {
    return <MonographApp onSwitchToV3={() => switchShell("desk")} />;
  }

  if (shell === "v3") {
    return (
      <>
        <TerminalApp />
        <button
          type="button"
          data-testid="switch-to-v4"
          onClick={() => switchShell("desk")}
          title="Return to UI Showroom (Direction D Desk)"
          className="fixed bottom-3 right-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-amber-500/45 bg-[#111317]/95 px-3 py-1.5 text-[11px] font-mono text-amber-300 shadow-lg backdrop-blur-md hover:border-amber-400 cursor-pointer"
        >
          <ArrowLeftRight className="h-3 w-3 shrink-0" />
          <span>v3 Classic ⇄ Showroom</span>
        </button>
      </>
    );
  }

  return (
    <>
      <ShowroomRoot activeUi={shell} onSwitchUi={switchShell} />

      {/* Sleek Floating Showroom Switcher Pill */}
      <div
        data-testid="showroom-switcher"
        role="group"
        aria-label="Live UI Showroom Switcher"
        className="fixed top-2 right-2 lg:top-2.5 lg:right-3 z-40 inline-flex items-center gap-0.5 rounded-full border border-white/15 bg-[#0B0D11]/90 p-0.5 sm:p-1 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl max-w-[calc(100vw-1rem)]"
      >
        {SHOWROOM_BUTTONS.map((btn) => {
          const active = shell === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              data-testid={`switcher-btn-${btn.id}`}
              onClick={() => switchShell(btn.id)}
              className={`rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                active
                  ? "bg-amber-500 text-black font-semibold"
                  : "text-gray-300 hover:text-white hover:bg-white/10"
              }`}
            >
              {btn.label}
            </button>
          );
        })}
      </div>
    </>
  );
}
