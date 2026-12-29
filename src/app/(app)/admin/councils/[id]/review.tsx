"use client";

import { useState } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { Action, Item } from "@/lib/councils/draft";
import { USE_LABELS, USES, type Use } from "@/lib/councils/slots";
import { decideAction } from "../actions";
import { useAction } from "../use-action";
import { FileLink } from "./documents";
import { readForm, startForm, ValueFields, type ValueForm } from "./value-fields";

type Docs = { id: string; title: string }[];
const WHY: Record<NonNullable<Item["why"]>, string> = { condition: "Has a condition", scanned: "Scanned page", mismatch: "Quote or figure to check", gap: "Expected, not found", base: "In the current pack, not found" };
const BUTTONS: Record<Action, string> = { accept: "Accept", edit: "Edit…", reject: "Reject…", dismiss: "Dismiss as false alarm…", enter: "Enter the rule…", none: "The council has none", gap: "Leave as a gap", keep: "Keep", remove: "Remove…" };
const usesText = (uses: Use[]) => uses.map((u) => USE_LABELS[u]).join(", ");
const titleOf = (i: Item) => i.what + (i.uses.length && i.kind !== "permission" && i.kind !== "gap" ? `: ${usesText(i.uses)}` : "");

export function Review({ draftId, items, documents }: { draftId: string; items: Item[]; documents: Docs }) {
  const open = items.filter((i) => i.state === "open");
  const lists: [string, string, Item[]][] = [
    ["tested", "Sites are tested on these, or charged by them", open.filter((i) => i.kind !== "base" && i.tested)],
    ["info", "Information only", open.filter((i) => i.kind !== "base" && !i.tested)],
    ["base", "In the current pack, not found in what was read", open.filter((i) => i.kind === "base")],
  ];
  const at = (s: Item["state"]) => items.filter((i) => i.state === s);
  return (
    <div className="space-y-6">
      <h3 className="text-lg font-semibold" data-testid="open-count">
        Exceptions to review ({open.length})
      </h3>
      {open.length === 0 && <Notice tone="success">No exceptions are open.</Notice>}
      {lists.map(([key, title, list]) =>
        list.length === 0 ? null : (
          <div key={key} className="space-y-3" data-exceptions={key}>
            <h4 className="font-semibold">
              {title} ({list.length})
            </h4>
            <ul className="space-y-3">
              {list.map((i) => (
                <li key={i.key} className="rounded-lg border-2 border-tan/50 bg-white/60 p-4">
                  <Exception draftId={draftId} i={i} documents={documents} />
                </li>
              ))}
            </ul>
          </div>
        ),
      )}
      <Settled draftId={draftId} testid="auto" title="Will publish as Confirmed: passed every check" items={at("auto")} documents={documents} />
      <Settled draftId={draftId} testid="reviewed" title="Reviewed by a person" items={at("reviewed")} documents={documents} />
      <Settled draftId={draftId} testid="left-out" title="Left out" items={at("left_out")} documents={documents} />
    </div>
  );
}

const Facts = ({ i }: { i: Item }) => (
  <>
    <p className="break-words">{i.value}</p>
    {i.condition && <p>Only where: {i.condition}</p>}
    {i.areas && <p>Land: {i.areas}</p>}
    {i.document && (
      <p className="text-olive/75">
        {[i.document, i.clause, i.page ? `page ${i.page}` : null].filter(Boolean).join(" · ")}
      </p>
    )}
    {i.note && <p className="text-olive/75">{i.note}</p>}
  </>
);

/** Browsable and closed at first: what needs no one, and what has been dealt with. */
function Settled({ draftId, testid, title, items, documents }: { draftId: string; testid: string; title: string; items: Item[]; documents: Docs }) {
  const a = useAction();
  if (!items.length) return null;
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4" data-testid={testid}>
      <summary className="min-h-11 cursor-pointer py-2.5 font-medium">
        {title} ({items.length})
      </summary>
      {a.error && <Notice tone="error">{a.error}</Notice>}
      {groups.map((g) => (
        <div key={g} className="py-2">
          <h4 className="text-sm font-semibold">{g}</h4>
          <ul className="divide-y divide-olive/10">
            {items
              .filter((i) => i.group === g)
              .map((i) => (
                <li key={i.key} className="space-y-1 py-2 text-sm" data-item={i.key}>
                  <p className="font-medium">{titleOf(i)}</p>
                  <Facts i={i} />
                  {i.decision ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        {i.decision.text}
                        {i.decision.reason && `: ${i.decision.reason}`}
                      </span>
                      {/* A rate left out with its whole plan: that's changed on the plan, in Areas. */}
                      {i.actions.length > 0 && (
                        <button type="button" className={buttonClass.quiet} disabled={a.pending} onClick={() => a.run(() => decideAction(draftId, i.key, null))}>
                          Undo
                        </button>
                      )}
                    </div>
                  ) : (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2.5">Quote and changes</summary>
                      <Exception draftId={draftId} i={i} documents={documents} bare />
                    </details>
                  )}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

function Exception({ draftId, i, documents, bare = false }: { draftId: string; i: Item; documents: Docs; bare?: boolean }) {
  const a = useAction();
  const [doing, setDoing] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const needsReason = (x: Action) => x === "dismiss" || x === "remove" || (x === "reject" && !!i.replaces);
  const act = (action: Action, extra: object = {}) => a.run(() => decideAction(draftId, i.key, { action, reason, ...extra }), () => (setDoing(null), setReason("")));
  const press = (x: Action) => (x === "edit" || x === "enter" || needsReason(x) ? setDoing(doing === x ? null : x) : act(x));
  return (
    <div className="space-y-3 text-sm" data-exception={bare ? undefined : i.key} data-why={i.why ?? undefined}>
      {!bare && (
        <div className="space-y-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-base font-semibold">{titleOf(i)}</span>
            {i.why && <span className="rounded-full border border-tan px-2 py-0.5 text-xs font-medium">{WHY[i.why]}</span>}
          </p>
          <Facts i={i} />
          {i.reopened && <p className="font-medium">You decided this before, but something new has come up since.</p>}
          {i.replaces && <p>Would replace &quot;{i.replaces}&quot; in the current pack.</p>}
        </div>
      )}
      {i.flags.length > 0 && (
        <ul className="list-disc pl-5" aria-label="What to check">
          {i.flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {i.quotes.filter((q) => q.quote).map((q, n) => (
        <blockquote key={n} className="border-l-4 border-tan/60 pl-3">
          <p className="break-words">&ldquo;{q.quote}&rdquo;</p>
          <footer className="text-olive/75">Page {q.page}</footer>
        </blockquote>
      ))}
      {i.documentId && <FileLink draftId={draftId} documentId={i.documentId} page={i.page} label={i.page ? `See page ${i.page}` : "See the document"} />}
      <div className="flex flex-wrap gap-2">
        {i.actions.map((x) => (
          <button key={x} type="button" className={x === "accept" || x === "keep" ? buttonClass.primary : buttonClass.secondary} disabled={a.pending} aria-expanded={x === "edit" || x === "enter" || needsReason(x) ? doing === x : undefined} onClick={() => press(x)}>
            {x === "reject" && !i.replaces ? "Reject" : BUTTONS[x]}
          </button>
        ))}
      </div>
      {i.condition && i.tested === false && i.actions.includes("accept") && <p className="text-olive/75">Accept or dismiss it with its condition and it&apos;s Confirmed, shown on the site for information. To test sites on it, use Edit to clear the condition.</p>}
      {doing && needsReason(doing) && (
        <div className="space-y-2">
          <label className="block space-y-1">
            <span className="block font-medium">{doing === "dismiss" ? "Why is it a false alarm?" : doing === "remove" ? "Why does it come out?" : "Why leave it out? It replaces a rule in the current pack"}</span>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </label>
          <button type="button" className={buttonClass.primary} disabled={a.pending || reason.trim().length < 3} onClick={() => act(doing)}>
            {doing === "dismiss" ? "Dismiss and confirm the rule" : doing === "remove" ? "Remove it" : "Leave it out"}
          </button>
        </div>
      )}
      {(doing === "edit" || doing === "enter") && <EditForm key={doing} i={i} entering={doing === "enter"} documents={documents} pending={a.pending} onSave={(edit) => act(doing, { edit })} onCancel={() => setDoing(null)} />}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

function EditForm({ i, entering, documents, pending, onSave, onCancel }: { i: Item; entering: boolean; documents: Docs; pending: boolean; onSave: (edit: object) => void; onCancel: () => void }) {
  const permission = i.group === "Permissibility";
  const levy = i.group === "Contributions";
  const [value, setValue] = useState<ValueForm>(() => startForm(i.raw, levy));
  const [answer, setAnswer] = useState(i.value === "Permitted" || i.value === "Prohibited" ? i.value : "");
  const [clause, setClause] = useState(entering ? "" : i.clause);
  const [condition, setCondition] = useState(i.condition ?? "");
  const [uses, setUses] = useState<Use[]>(i.uses);
  const [doc, setDoc] = useState(documents[0]?.id ?? "");
  const [page, setPage] = useState("");
  return (
    <form
      className="space-y-3 rounded-lg border-2 border-olive/15 bg-cream/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ clause, ...(permission ? { permission: answer } : { value: readForm(value) }), ...(permission || levy ? {} : { condition, uses }), ...(entering ? { documentId: doc, page: page.trim() || null } : {}) });
      }}
    >
      {permission ? (
        <label className="block space-y-1">
          <span className="block font-medium">With consent in this zone</span>
          <select className={inputClass} value={answer} onChange={(e) => setAnswer(e.target.value)} required>
            <option value="">Choose…</option>
            <option>Permitted</option>
            <option>Prohibited</option>
          </select>
        </label>
      ) : (
        <ValueFields form={value} unit={i.unit} levy={levy} onChange={setValue} />
      )}
      {!permission && !levy && (
        <>
          <fieldset>
            <legend className="font-medium">Applies to</legend>
            {USES.map((u) => (
              <label key={u} className="mr-4 inline-flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-5" checked={uses.includes(u)} onChange={(e) => setUses(e.target.checked ? [...uses, u] : uses.filter((x) => x !== u))} />
                {USE_LABELS[u]}
              </label>
            ))}
          </fieldset>
          <label className="block space-y-1">
            <span className="block font-medium">Condition (leave blank if it always applies)</span>
            <input className={inputClass} value={condition} onChange={(e) => setCondition(e.target.value)} maxLength={160} />
            <span className="block text-olive/75">With a condition the rule is shown for information. Without one, sites are tested on it where the app can.</span>
          </label>
        </>
      )}
      {entering && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block font-medium">Document</span>
            <select className={inputClass} value={doc} onChange={(e) => setDoc(e.target.value)} required>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block font-medium">Page of the file (optional)</span>
            <input className={inputClass} inputMode="numeric" value={page} onChange={(e) => setPage(e.target.value)} />
          </label>
        </div>
      )}
      <label className="block space-y-1">
        <span className="block font-medium">Clause or section</span>
        <input className={inputClass} value={clause} onChange={(e) => setClause(e.target.value)} maxLength={100} required />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Saving…" : "Save as Confirmed"}
        </button>
        <button type="button" className={buttonClass.quiet} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
