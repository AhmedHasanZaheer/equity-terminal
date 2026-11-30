"use client";

import React from "react";

interface XRayTagProps {
  active: boolean;
  tag?: string | null;
  accession?: string | null;
  cusip?: string | null;
  timestamp?: string | null;
  formula?: string | null;
}

export function XRayTag({
  active,
  tag,
  accession,
  cusip,
  timestamp,
  formula,
}: XRayTagProps) {
  if (!active) return null;

  const parts: string[] = [];
  if (tag) parts.push(`XBRL:${tag}`);
  if (accession) parts.push(`ACC:${accession}`);
  if (cusip) parts.push(`CUSIP:${cusip}`);
  if (timestamp) parts.push(`TS:${timestamp.slice(0, 16)}`);
  if (formula) parts.push(formula);

  if (parts.length === 0) return null;

  return (
    <span
      data-testid="xray-badge"
      className="xray-callout inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[10px] font-mono leading-tight tracking-tight max-w-full break-all"
    >
      {parts.join(" · ")}
    </span>
  );
}
