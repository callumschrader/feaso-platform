"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { buttonClass, Field, inputClass, Notice } from "@/components/ui";
import type { AreaMethod } from "@/lib/councils/areas";
import { createDraftAction } from "./actions";
import { AreaFields } from "./area-fields";
import { useAction } from "./use-action";

export function NewCouncil() {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [council, setCouncil] = useState("");
  const [method, setMethod] = useState<AreaMethod>("none");
  const [area, setArea] = useState("");
  return (
    <form
      className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4"
      data-testid="new-council"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await createDraftAction({ council, areaMethod: method, area });
          if (r.ok) router.push(`/admin/councils/${r.id}`);
          return r;
        });
      }}
    >
      <h3 className="font-semibold">New council</h3>
      <Field id="council-name" label="Council name" value={council} onChange={(e) => setCouncil(e.target.value)} maxLength={80} required />
      <AreaFields method={method} area={area} onMethod={setMethod} onArea={setArea} />
      <button type="submit" className={buttonClass.primary} disabled={pending || council.trim().length < 2}>
        {pending ? "Starting…" : "Start draft"}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}

export function UpdateCouncil({ packs }: { packs: { id: string; name: string; version: number }[] }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [packId, setPackId] = useState(packs[0]?.id ?? "");
  return (
    <form
      className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4"
      data-testid="update-council"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await createDraftAction({ packId });
          if (r.ok) router.push(`/admin/councils/${r.id}`);
          return r;
        });
      }}
    >
      <h3 className="font-semibold">Update an existing council</h3>
      <label className="block space-y-1 text-sm">
        <span className="block font-medium">Rule pack to update</span>
        <select className={inputClass} value={packId} onChange={(e) => setPackId(e.target.value)}>
          {packs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (version {p.version})
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-olive/75">Sites keep using the current version. The review shows what would change against it.</p>
      <button type="submit" className={buttonClass.primary} disabled={pending || !packId}>
        {pending ? "Starting…" : "Start update"}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}
