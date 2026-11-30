export type MonographTheme = "paper" | "ink";

export type MonographViewId =
  | "desk"
  | "gravity"
  | "valuation"
  | "options"
  | "market"
  | "filings";

export interface MonographPalette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  muted: string;
  subtle: string;
  border: string;
  grid: string;
  accent: string;
  accentSoft: string;
  pos: string;
  posSoft: string;
  neg: string;
  negSoft: string;
  neutral: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  crosshairLabelBg: string;
  planeGlass: string;
}

export function getMonographPalette(theme: MonographTheme): MonographPalette {
  if (theme === "paper") {
    return {
      bg: "#F6F4EF",
      surface: "#FFFFFF",
      surfaceAlt: "#EFECE5",
      ink: "#141517",
      muted: "#57534E",
      subtle: "#78716C",
      border: "#DCD8CE",
      grid: "rgba(220, 216, 206, 0.72)",
      accent: "#D94E28",
      accentSoft: "rgba(217, 78, 40, 0.14)",
      pos: "#15803D",
      posSoft: "rgba(21, 128, 61, 0.14)",
      neg: "#DC2626",
      negSoft: "rgba(220, 38, 38, 0.14)",
      neutral: "#64748B",
      tooltipBg: "#FFFFFF",
      tooltipBorder: "#DCD8CE",
      tooltipText: "#141517",
      crosshairLabelBg: "#E7E3D8",
      planeGlass: "rgba(246, 244, 239, 0.85)",
    };
  }
  return {
    bg: "#090A0C",
    surface: "#111317",
    surfaceAlt: "#171B22",
    ink: "#F3F4F6",
    muted: "#9CA3AF",
    subtle: "#6B7280",
    border: "#1F242D",
    grid: "rgba(31, 36, 45, 0.72)",
    accent: "#F59E0B",
    accentSoft: "rgba(245, 158, 11, 0.16)",
    pos: "#10B981",
    posSoft: "rgba(16, 185, 129, 0.16)",
    neg: "#F43F5E",
    negSoft: "rgba(244, 63, 94, 0.16)",
    neutral: "#94A3B8",
    tooltipBg: "#111317",
    tooltipBorder: "#262C36",
    tooltipText: "#F3F4F6",
    crosshairLabelBg: "#171B22",
    planeGlass: "rgba(17, 19, 23, 0.85)",
  };
}
