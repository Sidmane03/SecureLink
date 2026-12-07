"use client";

import { useRef, useState, type FormEvent } from "react";

type ShortLink = { shortUrl: string; expiresAt: string };

function readResult(data: unknown): ShortLink | null {
  if (!data || typeof data !== "object" ||
    !("shortUrl" in data) || typeof data.shortUrl !== "string" ||
    !("expiresAt" in data) || typeof data.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(data.expiresAt))) return null;
  try {
    const url = new URL(data.shortUrl);
    return ["https:", "http:"].includes(url.protocol) ? {
      shortUrl: url.href,
      expiresAt: data.expiresAt,
    } : null;
  } catch {
    return null;
  }
}

function readError(data: unknown) {
  if (data && typeof data === "object" && "error" in data && data.error &&
    typeof data.error === "object" && "message" in data.error && typeof data.error.message === "string") {
    return data.error.message;
  }
  return "The link could not be created. Please try again.";
}

export function LinkForm() {
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<ShortLink | null>(null);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [pending, setPending] = useState(false);
  const shortUrlField = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setResult(null);
    setError("");
    setCopyStatus("");

    try {
      const response = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data: unknown = await response.json();
      const link = response.status === 201 ? readResult(data) : null;
      if (link) setResult(link);
      else setError(readError(data));
    } catch {
      setError("The link service is unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.shortUrl);
      setCopyStatus("Link copied.");
    } catch {
      shortUrlField.current?.focus();
      shortUrlField.current?.select();
      setCopyStatus("Copy the selected link manually.");
    }
  }

  return (
    <section aria-label="URL shortener" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <form onSubmit={submit}>
        <label htmlFor="destination" className="font-semibold">Destination URL</label>
        <input
          id="destination"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={2048}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="example.com"
          aria-describedby="destination-help"
          className="mt-2 w-full rounded-lg border border-slate-400 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        />
        <p id="destination-help" className="mt-2 text-sm leading-relaxed text-slate-700">
          Enter example.com, example.org, or example.net. You can include https://.
        </p>
        <button type="submit" disabled={pending} className="mt-5 rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60">
          {pending ? "Creating…" : "Create short link"}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-red-800">{error}</p>}
      {result && (
        <div className="mt-6 border-t border-slate-200 pt-5">
          <label htmlFor="short-url" className="font-semibold">Your short link</label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input id="short-url" ref={shortUrlField} readOnly value={result.shortUrl} className="min-w-0 flex-1 rounded-lg border border-slate-400 px-3 py-2" />
            <button type="button" onClick={copy} className="rounded-lg border border-slate-400 px-4 py-2 font-semibold hover:bg-slate-100">Copy link</button>
          </div>
          <p className="mt-2 text-sm text-slate-700">
            Expires <time dateTime={result.expiresAt}>{new Date(result.expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>.
          </p>
        </div>
      )}
      <p role="status" className={copyStatus ? "mt-2 text-sm text-slate-700" : "sr-only"}>
        {copyStatus || (pending ? "Creating short link." : result ? "Short link created." : "")}
      </p>
    </section>
  );
}
