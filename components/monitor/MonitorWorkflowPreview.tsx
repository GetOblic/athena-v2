"use client";

import { useEffect, useState } from "react";

import { FloatingIntelligenceTasks } from "@/components/monitor/FloatingIntelligenceTasks";
import { MonitorCreation, type CreationDraft, type CreationScope } from "@/components/monitor/MonitorCreation";
import type { CustomerIntelligenceCatalog } from "@/lib/monitor/monitorDashboard";
import type { MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import { getTenantMessages } from "@/lib/tenantI18n/getTenantMessages";
import { ORGANIZATION_LANGUAGES, type OrganizationLanguage } from "@/services/organizationLanguage";

const TASK_STATES = [
  "unavailable",
  "disconnected",
  "connecting",
  "awaiting",
  "opening",
  "instructions",
  "collecting",
  "handoff",
  "completed",
  "partial",
  "failed",
  "cancelled",
  "server",
] as const;

const CREATION_STATES = ["empty", "valid", "invalid", "loading", "failure"] as const;

type TaskState = (typeof TASK_STATES)[number];
type CreationState = (typeof CREATION_STATES)[number];

function progress(patch: Partial<MonitorProgressView> = {}): MonitorProgressView {
  return {
    jobId: "preview-job",
    monitorId: "preview-monitor",
    status: "processing",
    terminal: false,
    catalogComplete: false,
    elapsedSeconds: 24,
    currentSourceId: "bonobo",
    currentRetailer: "Bonobo",
    phase: null,
    categories: ["Robes"],
    wholeCatalog: false,
    familiesDiscovered: 0,
    familiesAnalyzed: 0,
    familiesMatching: 0,
    familiesExtracted: 0,
    familiesReused: 0,
    familiesFailed: 0,
    acquisitionMode: "BROWSER_COMPANION",
    coverageClass: null,
    companionPhase: "awaiting",
    sources: [
      {
        sourceId: "bonobo",
        retailer: "Bonobo",
        status: "pending",
        familiesDiscovered: 0,
        familiesAnalyzed: 0,
        familiesMatching: 0,
        familiesExtracted: 0,
        familiesReused: 0,
        familiesFailed: 0,
      },
    ],
    ...patch,
  };
}

function previewTask(state: TaskState) {
  if (state === "collecting") {
    return progress({ companionPhase: "collecting", familiesAnalyzed: 12, currentRetailer: "Bonobo" });
  }
  if (state === "handoff") {
    return progress({
      currentSourceId: "breal",
      currentRetailer: "Bréal",
      sources: [
        {
          sourceId: "bonobo",
          retailer: "Bonobo",
          status: "partial",
          familiesDiscovered: 29,
          familiesAnalyzed: 29,
          familiesMatching: 1,
          familiesExtracted: 29,
          familiesReused: 0,
          familiesFailed: 0,
        },
        {
          sourceId: "breal",
          retailer: "Bréal",
          status: "pending",
          familiesDiscovered: 0,
          familiesAnalyzed: 0,
          familiesMatching: 0,
          familiesExtracted: 0,
          familiesReused: 0,
          familiesFailed: 0,
        },
      ],
    });
  }
  if (state === "completed") {
    return progress({
      status: "completed",
      terminal: true,
      catalogComplete: true,
      companionPhase: null,
      acquisitionMode: "BROWSER_COMPANION",
      sources: [
        {
          sourceId: "bonobo",
          retailer: "Bonobo",
          status: "completed",
          familiesDiscovered: 29,
          familiesAnalyzed: 29,
          familiesMatching: 1,
          familiesExtracted: 29,
          familiesReused: 0,
          familiesFailed: 0,
        },
      ],
    });
  }
  if (state === "partial") {
    return progress({ status: "partial", terminal: true, catalogComplete: false, coverageClass: "partial_sample", companionPhase: null });
  }
  if (state === "failed") {
    return progress({ status: "failed", terminal: true, coverageClass: "interrupted", companionPhase: null });
  }
  if (state === "cancelled") {
    return progress({ status: "cancelled", terminal: true, companionPhase: null });
  }
  if (state === "server") {
    return progress({
      acquisitionMode: "SERVER",
      companionPhase: null,
      phase: "extract",
      currentRetailer: "Toscane",
      currentSourceId: "toscane",
      familiesDiscovered: 8,
      familiesAnalyzed: 3,
      sources: [
        {
          sourceId: "toscane",
          retailer: "Toscane",
          status: "extracting",
          familiesDiscovered: 8,
          familiesAnalyzed: 3,
          familiesMatching: 0,
          familiesExtracted: 0,
          familiesReused: 0,
          familiesFailed: 0,
        },
      ],
    });
  }
  return progress();
}

function creationDraft(name: string, catalog: CustomerIntelligenceCatalog): CreationDraft {
  const source = catalog.sources.find((item) => item.id === "bonobo") ?? catalog.sources[0];
  const sourceId = source?.id ?? "bonobo";
  const scope: CreationScope = {
    mode: "categories",
    categories: [
      {
        categoryKey: "robes",
        displayName: "Robes",
        canonicalUrl: source?.canonicalWebsite ?? "https://www.bonoboplanet.com/",
        parentCategoryKey: null,
        productFamilyCount: null,
      },
    ],
    selectedKeys: ["robes"],
    status: "ready",
  };
  return {
    id: null,
    name,
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "companion",
    sourceIds: [sourceId],
    scopes: { [sourceId]: scope },
  };
}

function creationName(state: CreationState): string {
  if (state === "empty") return "";
  if (state === "invalid") return "x".repeat(121);
  return "Women's Fashion Intelligence";
}

export function MonitorWorkflowPreview({ catalog }: { catalog: CustomerIntelligenceCatalog }) {
  const [language, setLanguage] = useState<OrganizationLanguage>("en");
  const [taskState, setTaskState] = useState<TaskState>("disconnected");
  const [creationState, setCreationState] = useState<CreationState>("empty");
  const [creationNameValue, setCreationNameValue] = useState("");
  useEffect(() => {
    setCreationNameValue(creationName(creationState));
  }, [creationState]);
  const copy = getTenantMessages(language).monitor;
  const connected = taskState === "awaiting" || taskState === "opening" || taskState === "instructions" || taskState === "collecting" || taskState === "handoff";
  const link =
    taskState === "unavailable"
      ? "unavailable"
      : taskState === "connecting"
        ? "connecting"
        : taskState === "disconnected"
          ? "disconnected"
          : connected
            ? "connected"
            : "connected";
  const progressView = previewTask(taskState);
  const sources =
    taskState === "handoff"
      ? [
          {
            sourceId: "breal",
            websiteUrl: "https://www.breal.net/",
            selection: { mode: "categories", categoryUrls: ["https://www.breal.net/bijoux"] },
          },
        ]
      : [
          {
            sourceId: progressView.currentSourceId || "bonobo",
            websiteUrl: "https://www.bonoboplanet.com/",
            selection: { mode: "categories", categoryUrls: ["https://www.bonoboplanet.com/robes"] },
          },
        ];
  return (
    <div data-monitor-workflow-preview className="min-w-0 space-y-6 pb-48">
      <div className="rounded-[24px] border border-white/15 bg-white/[0.04] p-4 text-sm text-white/80">
        <p className="font-semibold text-white">Development workflow preview</p>
        <p className="mt-2 leading-6">
          Synthetic states only. Nothing here creates a Monitor, starts an acquisition, or writes to the database.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <label className="block text-sm">
            <span className="mb-1 block text-white/60">Language</span>
            <select
              className="min-h-11 rounded-2xl border border-white/30 bg-[#1a1e27] px-3 text-white"
              value={language}
              onChange={(event) => setLanguage(event.target.value as OrganizationLanguage)}
            >
              {ORGANIZATION_LANGUAGES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-white/60">Floating task</span>
            <select
              data-preview-task
              className="min-h-11 rounded-2xl border border-white/30 bg-[#1a1e27] px-3 text-white"
              value={taskState}
              onChange={(event) => setTaskState(event.target.value as TaskState)}
            >
              {TASK_STATES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-white/60">Final creation step</span>
            <select
              data-preview-creation
              className="min-h-11 rounded-2xl border border-white/30 bg-[#1a1e27] px-3 text-white"
              value={creationState}
              onChange={(event) => setCreationState(event.target.value as CreationState)}
            >
              {CREATION_STATES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <MonitorCreation
        copy={copy}
        locale={language}
        catalog={catalog}
        step="review"
        draft={creationDraft(creationNameValue, catalog)}
        mixed={false}
        saving={creationState === "loading"}
        activationError={creationState === "failure" ? copy.errors.generic : null}
        companionConnected={false}
        onIndustry={() => undefined}
        onCapability={() => undefined}
        onAnalysisMethod={() => undefined}
        onToggleSource={() => undefined}
        onScopeMode={() => undefined}
        onToggleCategory={() => undefined}
        onName={setCreationNameValue}
        onContinue={() => undefined}
        onBack={() => undefined}
        onReviewStep={() => undefined}
        onActivate={() => undefined}
        onCancel={() => undefined}
        onConnectCompanion={() => undefined}
        onDisconnectCompanion={() => undefined}
        onDiscoverCategories={() => undefined}
      />
      <FloatingIntelligenceTasks
        key={taskState}
        copy={copy}
        companionConnected={connected}
        companionLink={link}
        retailerPageOpen={taskState === "instructions"}
        retailerOpeningRequested={taskState === "opening"}
        onCancel={() => undefined}
        onConnect={() => undefined}
        onView={() => undefined}
        onDismiss={() => undefined}
        tasks={[
          {
            id: "preview-job",
            monitorId: "preview-monitor",
            monitorName: "Preview Monitor",
            capability: "Bestseller Intelligence",
            retailer: progressView.currentRetailer,
            active: taskState !== "completed" && taskState !== "partial" && taskState !== "failed" && taskState !== "cancelled",
            cancellationRequested: false,
            progress: progressView,
            sources,
          },
        ]}
      />
    </div>
  );
}
