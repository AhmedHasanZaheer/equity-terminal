"use client";

import React from "react";
import { CalendarClock } from "lucide-react";
import type { EarningsEventConfig, ReadingLens } from "@/types/terminal";
import { buildCatalystCountdowns } from "@/lib/catalysts";

interface CatalystCountdownStripProps {
  earnings?: EarningsEventConfig | null;
  lens: ReadingLens;
}

export function CatalystCountdownStrip({ earnings, lens }: CatalystCountdownStripProps) {
  const items = buildCatalystCountdowns(earnings);

  return (
    <div
      data-testid="catalyst-countdown-strip"
      className="border-b border-[#1F242D] bg-[#090A0C]/95"
    >
      <div className="mx-auto max-w-[1520px] px-3 sm:px-5 py-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <div className="inline-flex items-center gap-1.5 shrink-0 text-[10px] font-mono uppercase tracking-wider text-amber-400/90 pr-1">
          <CalendarClock className="h-3 w-3" />
          <span>{lens === "quant" ? "Event Clock" : "Upcoming Catalysts"}</span>
        </div>

        {items.map((item) => {
          const badgeStyle =
            item.urgency === "imminent"
              ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
              : item.urgency === "upcoming"
                ? "border-amber-500/25 bg-amber-500/10 text-amber-200"
                : item.urgency === "tbd"
                  ? "border-[#1F242D] bg-[#111317] text-gray-400"
                  : "border-[#1F242D] bg-[#111317] text-gray-300";

          return (
            <div
              key={item.id}
              title={`${item.subtitle}${item.targetDate ? ` · ${item.targetDate}` : ""}`}
              className="inline-flex items-center gap-2 shrink-0 rounded-md border border-[#1F242D] bg-[#111317] px-2.5 py-0.5 text-[11px]"
            >
              <span className="text-gray-400 whitespace-nowrap">{item.label}</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-mono-num font-semibold border ${badgeStyle}`}>
                {item.daysRemaining !== null ? `T-${item.daysRemaining}d` : "TBD"}
              </span>
              {item.targetDate && (
                <span className="hidden sm:inline text-[10px] font-mono-num text-gray-500">
                  {item.targetDate}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
