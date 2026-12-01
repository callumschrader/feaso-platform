import type { ComponentProps, ReactNode } from "react";

/**
 * Small JAC-themed building blocks. Touch targets are at least 44 px (min-h-11);
 * focus styling comes from the global :focus-visible rule.
 */

export const inputClass =
  "min-h-11 w-full rounded-md border-2 border-olive/25 bg-white/70 px-3 text-base text-olive placeholder:text-olive/50 focus:border-tan";

export const buttonClass = {
  primary:
    "inline-flex min-h-11 items-center justify-center rounded-md bg-olive px-5 font-medium text-cream hover:bg-olive/90 disabled:cursor-not-allowed disabled:opacity-60",
  secondary:
    "inline-flex min-h-11 items-center justify-center rounded-md border-2 border-olive px-5 font-medium text-olive hover:bg-olive/5 disabled:cursor-not-allowed disabled:opacity-60",
  quiet:
    "inline-flex min-h-11 items-center justify-center rounded-md px-3 font-medium text-olive underline-offset-4 hover:underline",
  danger:
    "inline-flex min-h-11 items-center justify-center rounded-md border-2 border-tan px-4 font-medium text-olive hover:bg-tan/10 disabled:opacity-60",
} as const;

export function Field({
  label,
  hint,
  id,
  ...input
}: { label: string; hint?: string; id: string } & ComponentProps<"input">) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input id={id} className={inputClass} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-olive/70">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Notice({ tone, children }: { tone: "error" | "info" | "success"; children: ReactNode }) {
  const styles = {
    error: "border-tan bg-tan/10",
    info: "border-olive/20 bg-white/60",
    success: "border-olive bg-olive/5",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-md border-2 px-4 py-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

/** Centred card used by the sign-in, link, password and 2FA pages. */
export function AuthShell({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex flex-1 items-start justify-center px-4 py-12 sm:items-center">
      <div className="w-full max-w-md">
        <p className="text-sm font-medium uppercase tracking-widest text-tan">JAC Projects</p>
        <h1 className="mt-1 text-3xl font-semibold">{title}</h1>
        {intro && <div className="mt-2 text-olive/80">{intro}</div>}
        <div className="mt-6 rounded-lg border-2 border-olive/10 bg-white/50 p-5 sm:p-6">{children}</div>
      </div>
    </main>
  );
}
