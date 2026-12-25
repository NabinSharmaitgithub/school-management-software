"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  listDataRequests, listMyDataRequests, submitDataRequest, updateDataRequest,
  type DataRequest,
} from "@/lib/data";
import { Alert, Button, Field, Select, StatusPill, Textarea } from "@/components/ui";

const TYPES: { value: DataRequest["type"]; label: string }[] = [
  { value: "access", label: "Access my / my child's information" },
  { value: "correction", label: "Correct information" },
  { value: "deletion", label: "Delete information" },
  { value: "export", label: "Export a copy" },
  { value: "other", label: "Other privacy request" },
];

/** File + track a data-subject request. Filing never deletes anything;
 *  an administrator verifies identity/guardianship and reviews it. */
export function PrivacyRequestPanel() {
  const [type, setType] = useState<DataRequest["type"]>("access");
  const [message, setMessage] = useState("");
  const [mine, setMine] = useState<DataRequest[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = () => listMyDataRequests().then(setMine).catch(() => {});
  useEffect(() => { load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 10) { setError("Please describe your request in a little more detail."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      await submitDataRequest(type, message.trim());
      setMessage("");
      setNotice("Request filed. The school office will verify your identity and respond.");
      await load();
    } catch (err) {
      setError((err as Error).message || "Could not file the request.");
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-on-surface-v2">
        Ask to access, correct, export or delete personal information. An
        administrator reviews every request and verifies identity/guardianship
        first — see the{" "}
        <Link href="/data-deletion" className="font-semibold text-primary underline">
          Data Deletion &amp; Rights page
        </Link>.
      </p>
      {notice && <Alert type="success" message={notice} />}
      {error && <Alert type="error" message={error} />}
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Request type">
          <Select value={type} onChange={(e) => setType(e.target.value as DataRequest["type"])}>
            {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
        <Field label="Details" hint="Student name, class and admission number help the office find the right record.">
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={2000} required />
        </Field>
        <Button type="submit" loading={saving}>File request</Button>
      </form>
      {mine.length > 0 && (
        <ul className="space-y-2">
          {mine.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm">
              <StatusPill tone={r.status === "completed" ? "success" : r.status === "rejected" ? "danger" : "warning"}>
                {r.status.replace("_", " ")}
              </StatusPill>
              <span className="font-medium text-on-surface">{TYPES.find((t) => t.value === r.type)?.label ?? r.type}</span>
              <span className="text-muted">{new Date(r.created_at).toLocaleDateString()}</span>
              {r.admin_note && <span className="w-full text-on-surface-v2">{r.admin_note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Admin review queue (Admin Settings → Legal). */
export function DataRequestsAdmin() {
  const [rows, setRows] = useState<DataRequest[]>([]);
  const [error, setError] = useState("");
  const load = () => listDataRequests().then(setRows).catch((e) => setError((e as Error).message));
  useEffect(() => { load(); }, []);

  async function setStatus(r: DataRequest, status: DataRequest["status"]) {
    try { await updateDataRequest(r.id, status, r.admin_note ?? ""); await load(); }
    catch (e) { setError((e as Error).message || "Update failed."); }
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-on-surface">Privacy &amp; data requests</h3>
      <p className="text-sm text-on-surface-v2">
        Verify identity/guardianship before disclosing or deleting anything.
        Record what was done (or why a record must be retained) in the note via
        the status change audit trail.
      </p>
      {error && <Alert type="error" message={error} />}
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No requests yet.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-xl border border-border px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill tone={r.status === "completed" ? "success" : r.status === "rejected" ? "danger" : "warning"}>
                  {r.status.replace("_", " ")}
                </StatusPill>
                <span className="font-medium text-on-surface">{r.type}</span>
                <span className="text-muted">{r.requester_email}</span>
                <span className="text-muted">{new Date(r.created_at).toLocaleDateString()}</span>
                <span className="ml-auto flex gap-2">
                  {(["in_progress", "completed", "rejected"] as const).map((s) => (
                    <Button key={s} variant="ghost" size="sm" onClick={() => setStatus(r, s)}>
                      {s.replace("_", " ")}
                    </Button>
                  ))}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-on-surface-v2">{r.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
