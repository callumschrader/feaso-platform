"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** A table row that opens its site wherever it's clicked. The site's name is the real link, for keyboards and screen readers. */
export function ClickRow({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      className="cursor-pointer hover:bg-olive/5"
      data-testid="site-row"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a, button") || window.getSelection()?.toString()) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey) window.open(href, "_blank", "noopener");
        else router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
