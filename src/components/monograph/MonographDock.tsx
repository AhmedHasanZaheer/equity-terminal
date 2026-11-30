"use client";

import React from "react";
import {
  Activity,
  BarChart3,
  Box,
  FileSpreadsheet,
  Layers,
  ShieldCheck,
} from "lucide-react";
import type { MonographViewId } from "./theme";

interface MonographDockProps {
  activeView: MonographViewId;
  onSelectView: (view: MonographViewId) => void;
}

const DOCK_ITEMS: Array<{
  id: MonographViewId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "desk", label: "Desk", mobileLabel: "Desk", icon: Activity },
  { id: "gravity", label: "Gravity", mobileLabel: "3D", icon: Box },
  { id: "valuation", label: "Valuation", mobileLabel: "Val", icon: ShieldCheck },
  { id: "options", label: "Options", mobileLabel: "Opt", icon: BarChart3 },
  { id: "market", label: "Market", mobileLabel: "Mkt", icon: Layers },
  { id: "filings", label: "Filings", mobileLabel: "Docs", icon: FileSpreadsheet },
];

export function MonographDock({ activeView, onSelectView }: MonographDockProps) {
  return (
    <div
      className="fixed inset-x-0 z-40 flex justify-center pointer-events-none px-2"
      style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <nav
        aria-label="Monograph Navigation Dock"
        data-testid="monograph-dock"
        className="pointer-events-auto m-dock-glass border rounded-full px-1 py-1 shadow-xl grid grid-cols-6 sm:flex items-center gap-0.5 sm:gap-1 w-full max-w-[372px] sm:w-auto sm:max-w-[calc(100vw-1rem)]"
      >
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`dock-${item.id}`}
              onClick={() => onSelectView(item.id)}
              className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-1 sm:px-3.5 py-1.5 text-[10px] sm:text-xs font-mono transition-all cursor-pointer ${
                active
                  ? "bg-[var(--m-accent)] text-white font-semibold shadow-sm"
                  : "text-[var(--m-muted)] hover:text-[var(--m-ink)] hover:bg-[var(--m-surface-2)]"
              }`}
            >
              <Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
              <span className="sm:hidden">{item.mobileLabel}</span>
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
