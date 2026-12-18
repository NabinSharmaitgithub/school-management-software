"use client";

/** SMC / PTA member lists per session → iemis_committees/{session}. */
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { CommitteeMember } from "@/lib/iemis";
import { ETHNICITIES, ETHNICITY_LABELS, isValidBsDate } from "@/lib/iemis";
import {
  Alert, Button, Card, FormField, Input, PageHeader, Select, Skeleton,
} from "@/components/ui";
import {
  IEMIS_COLLECTIONS, IemisGate, IemisNav, saveIemisDoc, SessionSelect,
  useIemisData, useIemisSession,
} from "@/components/iemis/shared";

const emptyMember = (): CommitteeMember => ({ name: "", role: "Member" });

function MemberEditor({
  title, members, onChange,
}: {
  title: string;
  members: CommitteeMember[];
  onChange: (members: CommitteeMember[]) => void;
}) {
  const update = (i: number, patch: Partial<CommitteeMember>) =>
    onChange(members.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-on-surface">{title}</h2>
        <Button variant="ghost" size="sm"
          onClick={() => onChange([...members, emptyMember()])}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add member
        </Button>
      </div>
      {members.length === 0 && (
        <p className="text-sm text-muted">No members yet. Add the chairperson first.</p>
      )}
      {members.map((m, i) => (
        <div key={i} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_9rem_11rem_auto]">
          <FormField label={`Name (${title} ${i + 1})`} htmlFor={`${title}-name-${i}`}>
            <Input id={`${title}-name-${i}`} value={m.name}
              onChange={(e) => update(i, { name: e.target.value })} />
          </FormField>
          <FormField label="Role" htmlFor={`${title}-role-${i}`}>
            <Select id={`${title}-role-${i}`} value={m.role}
              onChange={(e) => update(i, { role: e.target.value })}>
              <option>Chairperson</option>
              <option>Member</option>
              <option>Member-Secretary</option>
              <option>Teacher representative</option>
              <option>Parent representative</option>
              <option>Local level representative</option>
              <option>Other</option>
            </Select>
          </FormField>
          <FormField label="Gender" htmlFor={`${title}-gender-${i}`}>
            <Select id={`${title}-gender-${i}`} value={m.gender ?? ""}
              onChange={(e) => update(i, { gender: e.target.value || undefined })}>
              <option value="">Select…</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          <FormField label="Caste/ethnicity" htmlFor={`${title}-ethnicity-${i}`}>
            <Select id={`${title}-ethnicity-${i}`} value={m.ethnicity ?? ""}
              onChange={(e) => update(i, { ethnicity: e.target.value || undefined })}>
              <option value="">Select…</option>
              {ETHNICITIES.filter((e) => e !== "unknown").map((e) => (
                <option key={e} value={e}>{ETHNICITY_LABELS[e]}</option>
              ))}
            </Select>
          </FormField>
          <div className="flex items-end">
            <Button variant="danger" size="sm"
              aria-label={`Remove ${m.name || `${title} member ${i + 1}`}`}
              onClick={() => onChange(members.filter((_, idx) => idx !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}

function CommitteesForm({ email }: { email: string }) {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const [smc, setSmc] = useState<CommitteeMember[]>([]);
  const [pta, setPta] = useState<CommitteeMember[]>([]);
  const [smcDate, setSmcDate] = useState("");
  const [ptaDate, setPtaDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data.loading) return;
    setSmc(data.committees?.smc ?? []);
    setPta(data.committees?.pta ?? []);
    setSmcDate(data.committees?.smcFormedDateBs ?? "");
    setPtaDate(data.committees?.ptaFormedDateBs ?? "");
    // Sync once per load/session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  async function save() {
    for (const [label, value] of [["SMC", smcDate], ["PTA", ptaDate]] as const) {
      if (value.trim() && !isValidBsDate(value.trim())) {
        setError(`${label} formed date "${value}" is not a real BS date (YYYY-MM-DD).`);
        return;
      }
    }
    const partial = [...smc, ...pta].filter(
      (m) => !m.name.trim() && (m.gender || m.ethnicity || m.role !== "Member"));
    if (partial.length) {
      setError("A committee member row has details but no name. Add the name or remove the row.");
      return;
    }
    const clean = (members: CommitteeMember[]) =>
      members.filter((m) => m.name.trim() !== "")
        .map((m) => ({ ...m, name: m.name.trim() }));
    setSaving(true); setMessage(null); setError(null);
    try {
      await saveIemisDoc(IEMIS_COLLECTIONS.committees, session, {
        session,
        smc: clean(smc),
        pta: clean(pta),
        smcFormedDateBs: smcDate.trim() || undefined,
        ptaFormedDateBs: ptaDate.trim() || undefined,
      }, email);
      setMessage(`Committees saved for session ${session} BS.`);
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? `Save failed: ${e.message}`
        : "Save failed. Check Firestore rules for iemis_committees.");
    } finally {
      setSaving(false);
    }
  }

  if (data.loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="SMC / PTA committees"
        description="School Management Committee and Parent-Teacher Association members reported to IEMIS."
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis/committees" />
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      {message && <Alert type="success" message={message} />}
      {error && <Alert message={error} />}
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <FormField label="SMC formed date (BS, YYYY-MM-DD)" htmlFor="smc-formed">
          <Input id="smc-formed" value={smcDate}
            onChange={(e) => setSmcDate(e.target.value)} />
        </FormField>
        <FormField label="PTA formed date (BS, YYYY-MM-DD)" htmlFor="pta-formed">
          <Input id="pta-formed" value={ptaDate}
            onChange={(e) => setPtaDate(e.target.value)} />
        </FormField>
      </Card>
      <MemberEditor title="SMC" members={smc} onChange={setSmc} />
      <MemberEditor title="PTA" members={pta} onChange={setPta} />
      <Button onClick={save} loading={saving}>
        Save committees ({session} BS)
      </Button>
    </div>
  );
}

export default function IemisCommitteesPage() {
  return <IemisGate>{(email) => <CommitteesForm email={email} />}</IemisGate>;
}
