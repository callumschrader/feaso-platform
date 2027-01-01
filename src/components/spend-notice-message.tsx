import Link from "next/link";
import { Notice } from "@/components/ui";

/** The wording alone, without loading it: for browser components too. */
export function SpendMessage({ message, isAdmin }: { message: string | null; isAdmin: boolean }) {
  if (!message) return null;
  return (
    <div data-testid="spend-notice">
      <Notice tone="info">
        {message}
        {isAdmin && (
          <>
            {" "}
            <Link href="/admin/spend" className="font-medium underline underline-offset-4">
              See Spend
            </Link>
          </>
        )}
      </Notice>
    </div>
  );
}
