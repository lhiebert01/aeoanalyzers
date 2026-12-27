/**
 * Client half of the shared form protection (WO-PORTFOLIO-CONTACT-FORMS-001).
 * Every public form that emails the founder uses this hook: a Cloudflare Turnstile
 * widget (managed mode, verified on the server), one hidden honeypot field, the
 * form note, and the source fields (referring site and landing page, captured once
 * per visit by captureSource() in src/main.tsx; session storage only, no cookies).
 */
import React, { useCallback, useEffect, useId, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      getResponse: (id?: string) => string | undefined;
      remove: (id?: string) => void;
    };
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SITE_KEY: string = (import.meta as any).env?.VITE_TURNSTILE_SITE_KEY || "";

type Lang = "en";

const TEXT = {
  en: {
    note: "We welcome customer questions, partnerships, editorial interviews, podcasts and speaking invitations. We do not purchase placements, guest posts, backlinks or sponsored features.",
    honeypot: "Leave this field empty",
    loadFailed: "The security check did not load. Please reload the page, or try again later.",
    widgetLabel: "Security check",
  },
} as const;

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("ssr"));
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile script failed"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/** Call once at startup (src/main.tsx): remembers where this visit came from. */
export function captureSource() {
  try {
    if (!sessionStorage.getItem("cf_landing")) {
      sessionStorage.setItem("cf_landing", location.pathname + location.search + location.hash);
      sessionStorage.setItem("cf_referrer", document.referrer || "");
    }
  } catch {
    /* storage blocked: the email says "Not available" */
  }
}

export function useFormProtection(lang: Lang = "en") {
  const t = TEXT[lang];
  // Callback ref: forms that open later (click to reveal, modals) still get their widget.
  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const hpId = "hp-website-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => {
    if (!SITE_KEY || !holder) return; // no key (local dev): the server labels the message [Unverified]
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !holder || !window.turnstile || widgetId.current) return;
        widgetId.current = window.turnstile.render(holder, {
          sitekey: SITE_KEY,
          theme: "auto",
          size: "flexible",
          language: lang,
        });
      })
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current);
        } catch {
          /* already gone */
        }
      }
      widgetId.current = null;
    };
  }, [lang, holder]);

  /** Extra fields to merge into the JSON body. `website` is the honeypot, read from the form. */
  const extraFields = useCallback((form: HTMLFormElement | null) => {
    let referrer = "";
    let landing = "";
    try {
      referrer = sessionStorage.getItem("cf_referrer") || "";
      landing = sessionStorage.getItem("cf_landing") || "";
    } catch {
      /* ignore */
    }
    const hp = form?.querySelector<HTMLInputElement>('input[name="website"]')?.value ?? "";
    const token = widgetId.current && window.turnstile ? window.turnstile.getResponse(widgetId.current) || "" : "";
    return { website: hp, turnstileToken: token, referrer, landing, page: location.pathname + location.search };
  }, []);

  const reset = useCallback(() => {
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);

  const protectionFields = (
    <>
      <div
        aria-hidden="true"
        style={{ position: "absolute", left: "-10000px", top: "auto", width: 1, height: 1, overflow: "hidden" }}
      >
        <label htmlFor={hpId}>{t.honeypot}</label>
        <input id={hpId} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      {SITE_KEY ? <div ref={setHolder} aria-label={t.widgetLabel} className="min-h-[65px]" /> : null}
      {loadError ? (
        <p role="alert" className="text-sm text-red-700">
          {t.loadFailed}
        </p>
      ) : null}
    </>
  );

  const note = <p className="text-[13px] text-zinc-700 leading-relaxed">{t.note}</p>;

  return { extraFields, reset, protectionFields, note };
}
