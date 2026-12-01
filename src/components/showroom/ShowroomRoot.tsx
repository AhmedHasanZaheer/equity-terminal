"use client";

import React from "react";
import { TactileDeskShell } from "./TactileDeskShell";
import { MarketGravityShell } from "./MarketGravityShell";
import { ExecutiveDossierShell } from "./ExecutiveDossierShell";
import {
  DeepAnalyticsDrawer,
  ShowroomCommandPalette,
  type ShowroomUiId,
} from "./shared/DeepAnalyticsDrawer";
import { useTerminalData } from "./shared/useTerminalData";

export function ShowroomRoot({
  activeUi,
  onSwitchUi,
}: {
  activeUi: "desk" | "gravity" | "dossier";
  onSwitchUi: (ui: ShowroomUiId) => void;
}) {
  const td = useTerminalData();

  return (
    <>
      {activeUi === "desk" && <TactileDeskShell td={td} onSwitchUi={onSwitchUi} />}
      {activeUi === "gravity" && <MarketGravityShell td={td} onSwitchUi={onSwitchUi} />}
      {activeUi === "dossier" && <ExecutiveDossierShell td={td} onSwitchUi={onSwitchUi} />}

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
        onSwitchUi={onSwitchUi}
      />
    </>
  );
}
