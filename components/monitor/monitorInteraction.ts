/** Shared Monitor controls. One orange primary per context; other actions stay visibly clickable. */
export const monitorMotion =
  "cursor-pointer transition duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100";

export const monitorFocus =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]";

/** Contextual information controls. Desaturated blue distinguishes educational copy from commercial figures. */
export const monitorInfoIconClass =
  "text-[#8EACC8] hover:text-[#B8D0E8] focus-visible:text-[#B8D0E8] aria-expanded:text-[#B8D0E8]";

export const monitorInfoPanelClass =
  "rounded-2xl border border-[#354B60] bg-[#19232F] px-3 py-2 text-xs font-normal normal-case leading-5 tracking-normal text-[#C5D5E4]";

export const monitorInfoHeadingClass = "text-[11px] font-medium leading-4 text-[#A9C2DA]";

export const monitorPrimaryClass = `inline-flex min-h-11 items-center justify-center rounded-full bg-[#ff6600] px-5 text-sm font-semibold text-white shadow-[0_8px_20px_-12px_#ff6600] hover:bg-[#ff7a26] ${monitorMotion} ${monitorFocus} disabled:bg-[#ff6600]/35 disabled:text-white/70 disabled:shadow-none`;

export const monitorSecondaryClass = `inline-flex min-h-11 items-center justify-center rounded-full border border-white/25 bg-[#1a1e27] px-4 py-2 text-center text-sm font-semibold leading-snug text-white hover:border-white/45 hover:bg-[#242a36] ${monitorMotion} ${monitorFocus} disabled:border-white/10 disabled:bg-transparent disabled:text-white/35`;

export const monitorTertiaryClass = `inline-flex min-h-10 items-center justify-center rounded-full px-3 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white ${monitorMotion} ${monitorFocus} disabled:text-white/35`;

export const monitorDestructiveClass = `inline-flex min-h-11 items-center justify-center rounded-full border border-rose-300/35 bg-transparent px-4 text-sm font-semibold text-rose-100 hover:bg-rose-500/15 ${monitorMotion} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100`;

export const monitorNavActiveClass = `inline-flex min-h-11 items-center justify-center rounded-full border border-[#ff6600] bg-[#ff6600]/15 px-4 text-sm font-semibold text-white ${monitorMotion} ${monitorFocus}`;

export const monitorNavIdleClass = `inline-flex min-h-11 items-center justify-center rounded-full border border-white/20 bg-white/[0.04] px-4 text-sm font-semibold text-white/80 hover:border-white/40 hover:bg-white/[0.08] hover:text-white ${monitorMotion} ${monitorFocus}`;

export const monitorFieldClass =
  "w-full rounded-2xl border border-white/15 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder:text-white/35 transition duration-150 ease-out hover:border-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] motion-reduce:transition-none";

/** Prominent overview search. High contrast, with the same focus and motion language as other Monitor fields. */
export const monitorSearchFieldClass =
  "min-h-12 w-full rounded-2xl border border-white/55 bg-white/10 py-3 pl-12 pr-14 text-base text-white placeholder:text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition duration-150 ease-out hover:border-white/80 focus-visible:border-[#ff6600] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] motion-reduce:transition-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden";

export const monitorSelectClass = `min-h-11 w-full appearance-none rounded-2xl border border-white/25 bg-[#1a1e27] px-3 pr-10 text-sm font-semibold text-white hover:border-white/45 hover:bg-[#242a36] ${monitorMotion} ${monitorFocus}`;

export const monitorSelectActiveClass = `min-h-11 w-full appearance-none rounded-2xl border border-white/70 bg-[#242a36] px-3 pr-10 text-sm font-semibold text-white hover:border-white hover:bg-[#2c3342] ${monitorMotion} ${monitorFocus}`;

export const monitorIconButtonClass = `inline-flex h-11 w-11 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white ${monitorMotion} ${monitorFocus}`;

/** The mandatory Monitor name is a workflow field, so it stays visually ahead of ordinary inputs. */
export const monitorNameFieldClass =
  "min-h-12 w-full rounded-2xl border border-white/55 bg-white/10 px-4 py-3 text-base text-white placeholder:text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition duration-150 ease-out hover:border-white/80 focus-visible:border-[#ff6600] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] motion-reduce:transition-none";

export function monitorChoiceClass(selected: boolean): string {
  const face = selected
    ? "border-2 border-[#ff6600] bg-[#ff6600]/15"
    : "border border-white/20 bg-white/[0.04] hover:border-white/40 hover:bg-white/[0.08]";
  return `rounded-[24px] text-left ${face} ${monitorMotion} ${monitorFocus}`;
}
