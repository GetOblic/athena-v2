import type { Metadata } from "next";
import Link from "next/link";

import { privacyPolicyCopy, privacyPolicyLanguage } from "@/lib/browserAssistant/privacyPolicyCopy";
import {
  ORGANIZATION_LANGUAGE_LABELS,
  ORGANIZATION_LANGUAGES,
} from "@/services/organizationLanguage";

type PrivacyPageProps = {
  searchParams?: Promise<{ lang?: string }>;
};

export async function generateMetadata({ searchParams }: PrivacyPageProps): Promise<Metadata> {
  const params = searchParams ? await searchParams : {};
  const copy = privacyPolicyCopy(params.lang);
  return {
    title: `${copy.title} | Athena`,
    description: copy.summary,
  };
}

export default async function BrowserAssistantPrivacyPage({ searchParams }: PrivacyPageProps) {
  const params = searchParams ? await searchParams : {};
  const language = privacyPolicyLanguage(params.lang);
  const copy = privacyPolicyCopy(language);

  return (
    <main className="min-h-screen bg-[var(--athena-bg)] px-5 py-10 text-white sm:px-8 sm:py-14">
      <div className="mx-auto w-full max-w-3xl">
        <Link href="/" className="inline-block transition hover:opacity-90">
          <div className="text-3xl font-bold tracking-tight">ATHENA</div>
          <div className="mt-2 text-sm text-white/45">Intelligence OS</div>
        </Link>

        <p className="mt-10 text-xs font-semibold uppercase tracking-[0.28em] text-[var(--athena-orange)]">
          {copy.eyebrow}
        </p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">{copy.title}</h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-white/70">{copy.summary}</p>
        <p className="mt-3 text-sm text-white/45">{copy.updatedLabel}</p>

        <nav aria-label={copy.languagesLabel} className="mt-8 flex flex-wrap gap-2">
          {ORGANIZATION_LANGUAGES.map((code) => {
            const selected = code === language;
            const href = code === "en" ? "/browser-assistant/privacy" : `/browser-assistant/privacy?lang=${code}`;
            return (
              <Link
                key={code}
                href={href}
                hrefLang={code}
                aria-current={selected ? "page" : undefined}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  selected
                    ? "border-[var(--athena-orange)] bg-[var(--athena-orange)] text-black"
                    : "border-white/15 text-white/70 hover:border-white/40 hover:text-white"
                }`}
              >
                {ORGANIZATION_LANGUAGE_LABELS[code]}
              </Link>
            );
          })}
        </nav>

        <div className="mt-10 space-y-8">
          {copy.sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-8">
              <h2 className="text-xl font-semibold tracking-tight text-white">{section.heading}</h2>
              <div className="mt-3 space-y-3 text-sm leading-7 text-white/70 sm:text-base">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </section>
          ))}

          <section id="operator" className="rounded-[28px] border border-[var(--athena-border)] bg-[var(--athena-card)] p-6 sm:p-8">
            <h2 className="text-xl font-semibold tracking-tight">{copy.operatorHeading}</h2>
            <div className="mt-3 space-y-3 text-sm leading-7 text-white/70 sm:text-base">
              {copy.operatorParagraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              <p>
                <a
                  href={copy.relatedHref}
                  className="text-[var(--athena-orange)] underline decoration-[var(--athena-orange)]/40 underline-offset-4 hover:decoration-[var(--athena-orange)]"
                >
                  {copy.relatedLabel}
                </a>
              </p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
