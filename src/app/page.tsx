import React, { Suspense } from "react";
import { UiShellSwitcher } from "@/components/monograph/UiShellSwitcher";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F4EF] flex items-center justify-center text-xs font-mono text-[#141517]">
          Loading MONOGRAPH OS...
        </div>
      }
    >
      <UiShellSwitcher />
    </Suspense>
  );
}
