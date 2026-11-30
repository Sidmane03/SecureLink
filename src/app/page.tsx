import { LinkForm } from "../components/link-form";

export default function Home() {
  return (
    <main className="min-h-dvh bg-slate-100 px-4 py-12 text-slate-950 sm:py-20">
      <div className="mx-auto max-w-xl">
        <header className="mb-7">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">SecureLink</h1>
          <p className="mt-3 leading-relaxed text-slate-700">
            Shorten approved HTTPS links. Each short link expires after 24 hours.
          </p>
        </header>
        <LinkForm />
      </div>
    </main>
  );
}
