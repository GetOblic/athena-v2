import type { TenantMessages } from "@/lib/tenantI18n/types";

const spinnerClass =
  "inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600] motion-reduce:animate-none";

const skeletonClass =
  "animate-pulse rounded-[24px] border border-white/10 bg-white/[0.04] motion-reduce:animate-none";

export function AnalysisStartingNotice({ copy }: { copy: TenantMessages["monitor"] }) {
  return (
    <div
      data-analysis-starting
      className="rounded-2xl border border-[#ff6600]/50 bg-[#ff6600]/10 px-4 py-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-center gap-3">
        <span className={spinnerClass} data-analysis-starting-indicator aria-hidden="true" />
        <p className="text-sm font-semibold text-white">{copy.tasks.startingAnalysis}</p>
      </div>
      <p className="mt-2 text-sm leading-6 text-white/80">{copy.tasks.startingAnalysisSupport}</p>
    </div>
  );
}

/** Same structure as the Overview monitor loading panel, sized to the intelligence results layout. */
export function IntelligenceLoadingPanel({ copy }: { copy: TenantMessages["monitor"] }) {
  return (
    <section
      data-intelligence-loading
      className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5 sm:p-6"
      aria-busy="true"
      aria-live="polite"
      role="status"
    >
      <div className="flex items-center gap-3">
        <span className={spinnerClass} data-intelligence-loading-indicator aria-hidden="true" />
        <h2 className="text-xl font-semibold tracking-tight text-white">{copy.tasks.loadingIntelligenceHeading}</h2>
      </div>
      <p className="mt-2 text-sm leading-6 text-white/65">{copy.tasks.loadingIntelligenceSupport}</p>
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((item) => (
          <div key={item} data-intelligence-skeleton="distribution" className={`h-24 ${skeletonClass}`} />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((item) => (
          <div key={item} data-intelligence-skeleton="opportunity" className={`h-40 ${skeletonClass}`} />
        ))}
      </div>
    </section>
  );
}
