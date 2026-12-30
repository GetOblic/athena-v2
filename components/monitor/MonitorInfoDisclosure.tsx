"use client";

import { Info } from "lucide-react";

import {
  monitorFocus,
  monitorInfoHeadingClass,
  monitorInfoPanelClass,
} from "@/components/monitor/monitorInteraction";

export function MonitorInfoDisclosure({
  label,
  heading,
  headingClassName,
  children,
}: {
  label: string;
  heading?: string;
  headingClassName?: string;
  children: string;
}) {
  const icon = (
    <span
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#8EACC8] group-hover:text-[#B8D0E8] group-open:text-[#B8D0E8] ${monitorFocus}`}
      aria-hidden="true"
      data-monitor-info-icon
    >
      <Info className="h-3.5 w-3.5" strokeWidth={1.75} />
    </span>
  );
  const panel = (
    <div className={`mt-2 ${monitorInfoPanelClass}`} data-monitor-info-panel>
      {heading ? <p className={monitorInfoHeadingClass}>{heading}</p> : null}
      <p className={heading ? "mt-1" : undefined}>{children}</p>
    </div>
  );
  if (heading) {
    return (
      <details className="group min-w-0" data-monitor-info>
        <summary
          className={`flex cursor-pointer list-none items-start justify-between gap-2 whitespace-normal focus-visible:[&_[data-monitor-info-icon]]:text-[#B8D0E8] [&::-webkit-details-marker]:hidden ${monitorFocus} ${headingClassName ?? ""}`}
          aria-label={`${heading}. ${label}`}
        >
          <span className="min-w-0 flex-1">{heading}</span>
          {icon}
        </summary>
        {panel}
      </details>
    );
  }
  return (
    <details className="group relative inline-flex shrink-0 align-middle" data-monitor-info>
      <summary
        className={`inline-flex h-5 w-5 cursor-pointer list-none items-center justify-center rounded-full text-[#8EACC8] hover:text-[#B8D0E8] focus-visible:text-[#B8D0E8] group-open:text-[#B8D0E8] ${monitorFocus} [&::-webkit-details-marker]:hidden`}
        aria-label={label}
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </summary>
      <div className={`mt-2 max-w-sm ${monitorInfoPanelClass}`} data-monitor-info-panel>
        <p>{children}</p>
      </div>
    </details>
  );
}
