"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "./ui";

/** Submit button that disables itself and shows `pendingLabel` while the form's action runs. */
export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  className = "",
  ...rest
}: ComponentProps<"button"> & { pendingLabel?: string; variant?: keyof typeof buttonClass }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={`${buttonClass[variant]} ${className}`} {...rest}>
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}
