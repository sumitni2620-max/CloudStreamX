import { Loading } from "@/components/Loading";
import HardwareSettingsFeature from "@/lib/features/settings/hardware";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";

export const Route = createFileRoute("/settings/hardware")({
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <Suspense fallback={<Loading fullscreen />}>
      <HardwareSettingsFeature />
    </Suspense>
  );
}
