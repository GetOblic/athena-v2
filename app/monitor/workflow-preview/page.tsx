import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MonitorWorkflowPreview } from "@/components/monitor/MonitorWorkflowPreview";
import { customerIntelligenceCatalog } from "@/services/monitor/intelligenceNetwork";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Monitor workflow preview",
  robots: { index: false, follow: false },
};

export default function MonitorWorkflowPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MonitorWorkflowPreview catalog={customerIntelligenceCatalog()} />;
}
