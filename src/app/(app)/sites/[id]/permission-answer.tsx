import { VIA_SEPP } from "@/lib/pathways/permission";
import { answerKind } from "@/lib/sites/permission-meta";
import { PERMISSION_REASON_MAX, type PermissionEdit } from "@/lib/sites/edit";
import { readFieldMeta } from "@/lib/sites/field-meta";
import { permissibilityOf } from "@/lib/sites/pathways";
import type { SiteBundle } from "@/lib/sites/types";
import { RowConfirm, RowNote, RowSelect, RowSource, RowText } from "./value-row";

/**
 * Permissibility (Package D3): an output, so there's nothing to choose. Shows
 * the site's answer with its source, what the rules give now, the exclusions
 * still to check, and an override that needs a reason.
 * No "use client": the read-only panels render it on the server and call
 * permissionText there; the editor brings it into the browser itself.
 */
export type PermissionDraft = { choice: "" | "override" | "rules"; value: string; reason: string };
export const NO_PERMISSION_DRAFT: PermissionDraft = { choice: "", value: "", reason: "" };

/** An unfinished override is sent as it is: the save says what's missing. */
export function permissionEditOf(d: PermissionDraft): PermissionEdit | undefined {
  return d.choice === "" ? undefined : d.choice === "rules" ? { choice: "rules" } : ({ choice: "override", value: d.value, reason: d.reason } as PermissionEdit);
}

/** The answer in the row's value: "Permitted via Housing SEPP s 166", "Permitted (override)" or "Not known". */
export function permissionText(bundle: SiteBundle): string {
  const v = bundle.site.permissibility;
  if (!v || v === "Check") return "Not known";
  const e = readFieldMeta(bundle.site.field_meta).fields.permissibility;
  if (e?.override) return `${v} (override)`;
  return v === "Permitted" && e?.source?.startsWith(VIA_SEPP) ? VIA_SEPP : v;
}

/** For an answer the app didn't give (from before D3, or an override): what it works out now, and whether they agree. Null otherwise. */
export function appAnswerText(bundle: SiteBundle): string | null {
  const kind = answerKind(bundle.site);
  if (kind !== "typed" && kind !== "override") return null;
  const rules = permissibilityOf(bundle);
  if (!rules) return null;
  const answer = rules.value === "Check" ? "not settled" : rules.via === "sepp" ? "Permitted via s 166" : rules.via === "lep" ? `${rules.value} by the LEP` : `${rules.value} by the s10.7 certificate`;
  return `App: ${answer}${rules.confirmed || rules.value === "Check" ? "" : ", unconfirmed"}${rules.value === "Check" ? "" : rules.value === bundle.site.permissibility ? " – agrees" : " – differs"}`;
}

export function AppAnswer({ bundle }: { bundle: SiteBundle }) {
  const text = appAnswerText(bundle);
  return text && (
    <span className="block text-sm font-normal text-olive/80" data-testid="app-permission">
      {text}
    </span>
  );
}

export function PermissionAnswer({ bundle, prefix, draft, onDraft, confirmed, onConfirm }: { bundle: SiteBundle; prefix: string; draft?: PermissionDraft; onDraft?: (d: PermissionDraft) => void; confirmed?: boolean; onConfirm?: (on: boolean) => void }) {
  const e = readFieldMeta(bundle.site.field_meta).fields.permissibility;
  const kind = answerKind(bundle.site);
  const rules = permissibilityOf(bundle);
  const held = bundle.site.permissibility;
  const differs = !!rules && kind !== "none" && rules.value !== held;
  const viaSepp = !!e?.source?.startsWith(VIA_SEPP);
  const open = rules && held === "Permitted" && !(viaSepp && confirmed) ? rules.unchecked : [];
  return (
    <div className="space-y-3" data-testid="permission-answer" data-kind={kind}>
      {e?.override ? (
        <RowNote>
          <strong>Override:</strong> {held}. Reason: {e.override.reason}
        </RowNote>
      ) : kind === "typed" ? (
        <RowNote>{held}, entered by hand before the app worked this out.</RowNote>
      ) : (
        e && kind === "rules" && <RowSource source={e.source} url={e.sourceUrl} />
      )}
      {rules ? (
        <RowNote>
          <strong>{differs ? "Differs. The rules give:" : "The rules give:"}</strong> {rules.detail}.{rules.note ? ` ${rules.note}` : ""}
        </RowNote>
      ) : (
        !bundle.limited && <RowNote>No rule answers this here. An applied s10.7 certificate does, or override it with who confirmed it.</RowNote>
      )}
      {e?.certificate && <RowNote>The s10.7 certificate says {e.certificate.answer.toLowerCase()}.</RowNote>}
      {open.length > 0 && (
        <div>
          <p className="font-medium">Exclusions to check (Housing SEPP s 164):</p>
          <ul className="list-disc pl-5">
            {open.map((x) => (
              <li key={x.clause}>
                {x.clause}, {x.text}: {x.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      {onDraft && draft && (
        <>
          {e && !e.override && held === "Permitted" && onConfirm && <RowConfirm id={`${prefix}-ok`} label={viaSepp ? "Confirmed (I've checked the exclusions)" : "Confirmed"} checked={confirmed === true} onChange={onConfirm} />}
          {(kind === "override" || kind === "typed") && (
            <RowConfirm id={`${prefix}-rules`} label={rules ? "Use the rules' answer instead" : "Take this answer off"} checked={draft.choice === "rules"} onChange={(on) => onDraft(on ? { ...NO_PERMISSION_DRAFT, choice: "rules" } : NO_PERMISSION_DRAFT)} />
          )}
          <details open={draft.choice === "override" || undefined}>
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline-offset-4 hover:underline">Override…</summary>
            <div className="grid gap-3 sm:grid-cols-2">
              <RowSelect
                id={`${prefix}-override`}
                label="Your answer"
                value={draft.choice === "override" ? draft.value : ""}
                options={[
                  ["", "No override"],
                  ["Permitted", "Permitted"],
                  ["Prohibited", "Prohibited"],
                ]}
                onChange={(v) => onDraft(v ? { choice: "override", value: v, reason: draft.reason } : NO_PERMISSION_DRAFT)}
              />
              <RowText id={`${prefix}-reason`} label="Reason (required)" hint={`Who confirmed it and when, up to ${PERMISSION_REASON_MAX} characters`} value={draft.reason} onChange={(v) => onDraft({ ...draft, reason: v })} />
            </div>
          </details>
        </>
      )}
    </div>
  );
}
