import React, { Suspense } from "react";
import { UiShellSwitcher } from "@/components/UiShellSwitcher";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050608] flex items-center justify-center text-xs font-mono text-gray-300">
          Loading Market Gravity Engine...
        </div>
      }
    >
      <UiShellSwitcher />
    </Suspense>
  );
}
