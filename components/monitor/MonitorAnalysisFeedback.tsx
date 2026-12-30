"use client";

import { ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  monitorFocus,
  monitorInfoHeadingClass,
  monitorInfoPanelClass,
  monitorMotion,
} from "@/components/monitor/monitorInteraction";
import type { TenantMessages } from "@/lib/tenantI18n/types";

type FeedbackRating = "useful" | "not_quite";

type StoredFeedback = {
  rating: FeedbackRating;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
};

type MonitorAnalysisFeedbackProps = {
  jobId: string;
  copy: TenantMessages["monitor"];
  reserveFloatingTasks?: boolean;
};

function isRating(value: unknown): value is FeedbackRating {
  return value === "useful" || value === "not_quite";
}

export function MonitorAnalysisFeedback({
  jobId,
  copy,
  reserveFloatingTasks = false,
}: MonitorAnalysisFeedbackProps) {
  const labels = copy.feedback;
  const panelId = useId();
  const headingId = useId();
  const statusId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [eligible, setEligible] = useState(false);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState<FeedbackRating | null>(null);
  const [comment, setComment] = useState("");
  const [saved, setSaved] = useState<StoredFeedback | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ratingError, setRatingError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch(`/api/monitor/jobs/${jobId}/feedback`, {
          method: "GET",
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          feedback?: StoredFeedback | null;
          error?: { code?: string };
        };
        if (cancelled) return;
        if (!response.ok || payload.ok === false) {
          setEligible(false);
          return;
        }
        const feedback = payload.feedback;
        if (feedback && isRating(feedback.rating)) {
          setSaved(feedback);
          setRating(feedback.rating);
          setComment(feedback.comment ?? "");
        }
        setEligible(true);
      } catch {
        if (!cancelled) setEligible(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const first = panelRef.current?.querySelector<HTMLElement>("button, textarea");
    first?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!eligible) return null;

  const bottomClass = reserveFloatingTasks
    ? "bottom-[max(6.5rem,calc(env(safe-area-inset-bottom)+5.5rem))]"
    : "bottom-[max(1rem,env(safe-area-inset-bottom))]";

  async function submit() {
    if (saving) return;
    if (!rating) {
      setRatingError(true);
      setError(null);
      return;
    }
    setSaving(true);
    setError(null);
    setRatingError(false);
    setConfirmed(false);
    try {
      const response = await fetch(`/api/monitor/jobs/${jobId}/feedback`, {
        method: "PUT",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          comment,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        feedback?: StoredFeedback | null;
      };
      if (!response.ok || payload.ok === false || !payload.feedback || !isRating(payload.feedback.rating)) {
        setError(labels.failure);
        return;
      }
      setSaved(payload.feedback);
      setRating(payload.feedback.rating);
      setComment(payload.feedback.comment ?? "");
      setConfirmed(true);
    } catch {
      setError(labels.failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className={`pointer-events-none fixed right-3 z-20 flex max-w-[calc(100vw-1.5rem)] flex-col items-end sm:right-6 ${bottomClass}`}
      data-monitor-analysis-feedback={jobId}
    >
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={headingId}
          className={`pointer-events-auto mb-3 w-[min(22rem,calc(100vw-1.5rem))] ${monitorInfoPanelClass} p-4 shadow-[0_12px_32px_rgba(0,0,0,0.35)] max-sm:fixed max-sm:inset-x-3 max-sm:bottom-[max(1rem,env(safe-area-inset-bottom))] max-sm:mb-0 max-sm:w-auto`}
          data-monitor-feedback-panel
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={headingId} className={`text-sm ${monitorInfoHeadingClass}`}>
                {saved ? labels.existing : labels.heading}
              </h2>
              <p className="mt-1 text-xs leading-5 text-[#C5D5E4]">{labels.supporting}</p>
            </div>
            <button
              type="button"
              className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-[#8EACC8] hover:text-[#B8D0E8] ${monitorFocus}`}
              aria-label={labels.close}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 flex gap-2" role="group" aria-label={labels.heading}>
            <button
              type="button"
              className={`inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-2 rounded-full border px-3 text-sm ${monitorMotion} ${monitorFocus} ${
                rating === "useful"
                  ? "border-[#B8D0E8] bg-[#243140] text-[#B8D0E8]"
                  : "border-[#354B60] text-[#C5D5E4]"
              }`}
              aria-pressed={rating === "useful"}
              aria-label={labels.useful}
              onClick={() => {
                setRating("useful");
                setRatingError(false);
                setConfirmed(false);
              }}
            >
              <ThumbsUp className="h-4 w-4" aria-hidden="true" />
              {labels.useful}
            </button>
            <button
              type="button"
              className={`inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-2 rounded-full border px-3 text-sm ${monitorMotion} ${monitorFocus} ${
                rating === "not_quite"
                  ? "border-[#B8D0E8] bg-[#243140] text-[#B8D0E8]"
                  : "border-[#354B60] text-[#C5D5E4]"
              }`}
              aria-pressed={rating === "not_quite"}
              aria-label={labels.notQuite}
              onClick={() => {
                setRating("not_quite");
                setRatingError(false);
                setConfirmed(false);
              }}
            >
              <ThumbsDown className="h-4 w-4" aria-hidden="true" />
              {labels.notQuite}
            </button>
          </div>
          {ratingError ? (
            <p className="mt-2 text-xs text-[#C5D5E4]" role="alert">
              {labels.ratingRequired}
            </p>
          ) : null}

          <label className="mt-3 block text-xs text-[#A9C2DA]">
            {labels.commentLabel}
            <textarea
              className={`mt-1 min-h-24 w-full rounded-2xl border border-[#354B60] bg-[#15202b] px-3 py-2 text-sm text-[#C5D5E4] placeholder:text-[#8EACC8] ${monitorFocus}`}
              maxLength={2000}
              placeholder={labels.commentPlaceholder}
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                setConfirmed(false);
              }}
            />
          </label>

          <button
            type="button"
            className={`mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-full border border-[#354B60] bg-[#243140] px-4 text-sm font-semibold text-[#B8D0E8] ${monitorMotion} ${monitorFocus} disabled:opacity-50`}
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? labels.saving : saved ? labels.update : labels.send}
          </button>

          <p className="mt-2 text-[11px] leading-4 text-[#8EACC8]">{labels.privacy}</p>

          <div id={statusId} className="sr-only" aria-live="polite">
            {confirmed ? `${labels.confirmation} ${labels.confirmationSupporting}` : ""}
            {error ?? ""}
          </div>
          {confirmed ? (
            <div className="mt-3" data-monitor-feedback-confirmation>
              <p className="text-sm text-[#B8D0E8]">{labels.confirmation}</p>
              <p className="mt-1 text-xs text-[#C5D5E4]">{labels.confirmationSupporting}</p>
            </div>
          ) : null}
          {error ? (
            <p className="mt-3 text-sm text-[#C5D5E4]" role="alert" data-monitor-feedback-error>
              {error}
            </p>
          ) : null}
        </div>
      ) : null}

      <button
        ref={triggerRef}
        type="button"
        className={`pointer-events-auto inline-flex min-h-11 items-center justify-center rounded-full border border-[#354B60] bg-[#19232F] px-4 text-sm font-semibold text-[#8EACC8] hover:text-[#B8D0E8] ${monitorMotion} ${monitorFocus}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={labels.control}
        onClick={() => setOpen((current) => !current)}
      >
        {labels.control}
      </button>
    </div>
  );
}
