"use client";

/**
 * Admin Backup & Restore (Admin Settings → Backup).
 * Download: full server-side export of every school collection.
 * Restore: upload a backup file → server-validated preview of the
 * replace plan → typed confirmation → replace restore. The restoring
 * admin's own user record and append-only audit history are protected
 * server-side; login accounts/passwords are never in a backup.
 */
import { useRef, useState } from "react";
import { Download, ShieldAlert, Upload } from "lucide-react";
import { auth } from "@/lib/firebase";
import { Alert, Button, Card, Input } from "@/components/ui";

type Plan = {
  writes: Record<string, number>;
  deletes: Record<string, number>;
  totalWrites: number;
  totalDeletes: number;
  protectedUsers: number;
};
type Preview = {
  exportedAt: string;
  schoolName: string;
  exportedBy: string;
  counts: Record<string, number>;
  totalDocs: number;
  plan: Plan;
};

async function idToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sign in required.");
  return user.getIdToken();
}

async function gzip(text: string): Promise<Blob> {
  const stream = new Blob([text]).stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

async function readBackupText(file: File): Promise<string> {
  if (file.name.endsWith(".gz")) {
    const stream = file.stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }
  return file.text();
}

export function BackupRestore() {
  const [busy, setBusy] = useState<"download" | "preview" | "restore" | "">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileName, setFileName] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [understood, setUnderstood] = useState(false);
  const backupText = useRef<string>("");

  async function onDownload() {
    setBusy("download"); setError(""); setDone("");
    try {
      const res = await fetch("/api/backup", {
        headers: { Authorization: `Bearer ${await idToken()}` },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Backup failed (${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `academix-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setDone("Backup downloaded. Store it somewhere safe — it contains sensitive student and staff data, including payroll.");
    } catch (e) {
      setError((e as Error).message || "Backup failed.");
    } finally { setBusy(""); }
  }

  async function sendBackup(mode: "preview" | "restore"): Promise<Preview> {
    const body = await gzip(backupText.current);
    const res = await fetch("/api/backup/restore", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await idToken()}`,
        "Content-Type": "application/gzip",
        "x-backup-mode": mode,
        ...(mode === "restore" ? { "x-backup-confirm": "RESTORE" } : {}),
      },
      body,
    });
    const data = (await res.json().catch(() => ({}))) as Preview & { error?: string };
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy("preview"); setError(""); setDone("");
    setPreview(null); setConfirmText(""); setUnderstood(false);
    setFileName(file.name);
    try {
      backupText.current = await readBackupText(file);
      // Quick client-side sanity check; the server validates strictly.
      JSON.parse(backupText.current);
      setPreview(await sendBackup("preview"));
    } catch (e) {
      setError((e as Error).message || "That file could not be read as an Academix backup.");
    } finally { setBusy(""); }
  }

  async function onRestore() {
    setBusy("restore"); setError(""); setDone("");
    try {
      const result = await sendBackup("restore");
      setPreview(result);
      setConfirmText(""); setUnderstood(false);
      setDone(
        `Restore complete: ${result.plan.totalWrites} records written, ` +
        `${result.plan.totalDeletes} current records removed. ` +
        `Reload the page to see restored data.`
      );
    } catch (e) {
      setError((e as Error).message || "Restore failed.");
    } finally { setBusy(""); }
  }

  const rows = preview
    ? Object.entries(preview.counts).filter(([, n]) => n > 0)
    : [];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Download full backup
        </h2>
        <p className="text-sm text-muted">
          One JSON file with the entire school data: students, guardians,
          staff and payroll, classes, attendance, marks and exams, fees,
          invoices and payments, library, transport, hostel, timetable,
          announcements, IEMIS records, settings (including legal details),
          user roles and audit history.
        </p>
        <p className="flex gap-2 text-sm text-muted">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            The backup contains sensitive personal data. Store it safely and
            never share it publicly. Login passwords, API keys and social
            account tokens are never included; uploaded photos/documents stay
            in cloud storage — only their links are backed up.
          </span>
        </p>
        <Button onClick={() => void onDownload()} disabled={busy !== ""}>
          <Download className="h-4 w-4" aria-hidden="true" />
          {busy === "download" ? "Preparing backup…" : "Download backup"}
        </Button>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Restore from backup
        </h2>
        <p className="text-sm text-muted">
          Upload an Academix backup file. You will see exactly what it
          contains and what will change before anything is restored.
          Restoring <strong>replaces</strong> current school data with the
          backup; audit history is kept and your own admin access is
          protected. Login accounts are separate and are not restored.
        </p>
        <label className="block">
          <span className="sr-only">Choose backup file</span>
          <input
            type="file"
            accept=".json,.gz,application/json,application/gzip"
            disabled={busy !== ""}
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="block w-full text-sm text-muted file:mr-3 file:rounded-full file:border-0 file:bg-surface-muted file:px-4 file:py-2 file:text-sm file:font-semibold file:text-on-surface"
          />
        </label>
        {busy === "preview" && (
          <p className="text-sm text-muted" role="status">Checking backup file…</p>
        )}
        {preview && (
          <div className="space-y-3">
            <div className="rounded-xl bg-surface-muted p-3 text-sm text-on-surface">
              <p>
                <strong>{fileName}</strong> — backup from{" "}
                {new Date(preview.exportedAt).toLocaleString()}
                {preview.schoolName ? ` · ${preview.schoolName}` : ""}
                {preview.exportedBy ? ` · exported by ${preview.exportedBy}` : ""}
              </p>
              <p className="mt-1">
                {preview.totalDocs} records will be written;{" "}
                {preview.plan.totalDeletes} current records not in the backup
                will be removed.
              </p>
            </div>
            <div className="max-h-56 overflow-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-surface-muted text-muted">
                    <th className="px-3 py-2 font-semibold">Collection</th>
                    <th className="px-3 py-2 font-semibold">In backup</th>
                    <th className="px-3 py-2 font-semibold">Removed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([name, n]) => (
                    <tr key={name} className="border-t border-border">
                      <td className="px-3 py-1.5">{name}</td>
                      <td className="px-3 py-1.5">{n}</td>
                      <td className="px-3 py-1.5">{preview.plan.deletes[name] ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="flex items-start gap-2 text-sm text-on-surface">
              <input
                type="checkbox"
                checked={understood}
                onChange={(e) => setUnderstood(e.target.checked)}
                className="mt-1"
              />
              <span>
                I understand current school data will be replaced by this
                backup. I have downloaded a fresh backup first if I may need
                to undo this.
              </span>
            </label>
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Type RESTORE to confirm"
              aria-label="Type RESTORE to confirm"
            />
            <Button
              variant="danger"
              disabled={busy !== "" || !understood || confirmText !== "RESTORE"}
              onClick={() => void onRestore()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {busy === "restore" ? "Restoring…" : "Restore this backup"}
            </Button>
          </div>
        )}
      </Card>

      {(error || done) && (
        <div className="lg:col-span-2">
          {error && <Alert message={error} type="error" />}
          {done && !error && <Alert message={done} type="success" />}
        </div>
      )}
    </div>
  );
}
