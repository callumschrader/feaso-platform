import Link from "next/link";

/** Users | Sites | Councils | Settings | Spend, shown at the top of each Admin page. Links only: each page checks requireAdmin() itself. */
export function AdminNav({ current }: { current: "users" | "sites" | "councils" | "settings" | "spend" }) {
  const items = [
    ["users", "/admin/users", "Users"],
    ["sites", "/admin/sites", "Sites"],
    ["councils", "/admin/councils", "Councils"],
    ["settings", "/admin/settings", "Settings"],
    ["spend", "/admin/spend", "Spend"],
  ] as const;
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto border-b-2 border-olive/10">
      {items.map(([key, href, label]) => (
        <Link
          key={key}
          href={href}
          aria-current={current === key ? "page" : undefined}
          className={`-mb-0.5 inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${
            current === key ? "border-olive text-olive" : "border-transparent text-olive/70 hover:text-olive"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
