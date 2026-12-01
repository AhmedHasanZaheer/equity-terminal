"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { TerminalApp } from "./TerminalApp";
import { MarketGravityShell } from "./showroom/MarketGravityShell";
import {
  DeepAnalyticsDrawer,
  ShowroomCommandPalette,
} from "./showroom/shared/DeepAnalyticsDrawer";
import { useTerminalData } from "./showroom/shared/useTerminalData";

type UiShell = "gravity" | "v3";

function GravityApp({ onSwitchToV3 }: { onSwitchToV3: () => void }) {
  const td = useTerminalData();

  return (
    <>
      <MarketGravityShell td={td} onSwitchToV3={onSwitchToV3} />

      <DeepAnalyticsDrawer
        openTab={td.drawerTab}
        onChangeTab={td.setDrawerTab}
        bundle={td.bundle}
        entries={td.registry?.tickers ?? []}
        activeTicker={td.activeTicker}
        onSelectTicker={td.selectTicker}
        lens={td.lens}
        xrayMode={td.xrayMode}
      />

      <ShowroomCommandPalette
        open={td.paletteOpen}
        onClose={() => td.setPaletteOpen(false)}
        tickers={td.registry?.tickers ?? []}
        activeTicker={td.activeTicker}
        filings={td.bundle?.fundamentals?.data?.filings ?? []}
        xrayMode={td.xrayMode}
        onSelectTicker={td.selectTicker}
        onOpenDrawer={(tab) => td.setDrawerTab(tab)}
        onToggleXray={td.toggleXray}
        onSwitchUi={(ui) => {
          if (ui === "v3") onSwitchToV3();
        }}
      />
    </>
  );
}

export function UiShellSwitcher() {
  const [shell, setShell] = useState<UiShell>("gravity");
  const [hydrated, setHydrated] = useState(false);

  // Read ?ui=... inside useEffect so Next.js 16 static prerendering never bails out.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("ui")?.toLowerCase();
      if (q === "v3") {
        setShell("v3");
        window.localStorage.setItem("equity-terminal:ui-shell", "v3");
      } else if (q === "gravity") {
        setShell("gravity");
        window.localStorage.setItem("equity-terminal:ui-shell", "gravity");
      } else {
        // Normalize any retired experimental keys ("desk", "dossier", "v4") to flagship "gravity".
        const saved = window.localStorage.getItem("equity-terminal:ui-shell");
        if (saved === "v3") {
          setShell("v3");
        } else {
          setShell("gravity");
          window.localStorage.setItem("equity-terminal:ui-shell", "gravity");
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
      if (target === "gravity") {
        url.searchParams.delete("ui");
      } else {
        url.searchParams.set("ui", target);
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore URL/storage errors
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#050608] text-gray-300 flex items-center justify-center text-xs font-mono">
        Loading Market Gravity Engine...
      </div>
    );
  }

  if (shell === "v3") {
    return (
      <>
        <TerminalApp />
        <button
          type="button"
          data-testid="switch-to-gravity"
          onClick={() => switchShell("gravity")}
          title="Return to v4.1 Market Gravity Engine"
          className="fixed bottom-3 right-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-amber-500/45 bg-[#111317]/95 px-3 py-1.5 text-[11px] font-mono text-amber-300 shadow-lg backdrop-blur-md hover:border-amber-400 cursor-pointer"
        >
          <ArrowLeftRight className="h-3 w-3 shrink-0" />
          <span>v3 Classic ⇄ Gravity</span>
        </button>
      </>
    );
  }

  return <GravityApp onSwitchToV3={() => switchShell("v3")} />;
}
