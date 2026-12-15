import { redirect } from "next/navigation";
import { Suspense } from "react";
import { fullHref, isFullStep } from "@/lib/sites/routes";
import { SitesCrumb } from "../site-chrome";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** /sites/[id]/full and A1's /sites/[id]/full?tab=x → the step (A2). */
export default function FullIndex({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<SitesCrumb />}>
      <Redirect params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Redirect({ params, searchParams }: Props): Promise<never> {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  redirect(fullHref(id, isFullStep(tab) ? tab : "pathway"));
}
