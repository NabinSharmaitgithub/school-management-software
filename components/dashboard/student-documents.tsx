"use client";

/** Documents & Identity section shared by student create/edit/detail. */
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Button, Card, Field, Input } from "@/components/ui";
import { uploadStudentDocument } from "@/lib/data";
import { safeCloudinaryUrl } from "@/lib/security";
import { auth } from "@/lib/firebase";

/**
 * Identity documents upload as Cloudinary `authenticated` assets
 * (X-462fdb4fb2): the stored URL alone returns 401, so viewing goes
 * through a signed delivery URL minted by /api/cloudinary/sign for a
 * signed-in Admin/Teacher. Legacy public URLs (uploaded before this)
 * pass through unchanged until those assets are rotated/re-uploaded.
 */
const signedUrlCache = new Map<string, string>();

function useSignedDocumentUrl(rawValue: string): string {
  // Render-side allowlist: non-Cloudinary stored values never become links.
  const value = safeCloudinaryUrl(rawValue);
  const [url, setUrl] = useState(() =>
    value.includes("/image/authenticated/") ? (signedUrlCache.get(value) ?? "") : value
  );
  useEffect(() => {
    if (!value.includes("/image/authenticated/")) {
      setUrl(value);
      return;
    }
    const cached = signedUrlCache.get(value);
    if (cached) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const user = auth?.currentUser;
        if (!user) return;
        const idToken = await user.getIdToken();
        const res = await fetch("/api/cloudinary/sign", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ deliveryUrl: value }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { url?: string };
        if (data.url && !cancelled) {
          signedUrlCache.set(value, data.url);
          setUrl(data.url);
        }
      } catch {
        /* leave blank: no broken public link is rendered */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [value]);
  return url;
}
import {
  STUDENT_DOCUMENT_FIELDS,
  STUDENT_IDENTITY_FIELDS,
  hasStudentDocuments,
  type StudentDocumentKey,
} from "@/lib/student-documents";

function DocumentUpload({
  label,
  hint,
  kind,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  kind: "document" | "photo";
  value: string;
  onChange: (url: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    const okType =
      file.type.startsWith("image/") ||
      (kind === "document" && file.type === "application/pdf");
    if (!okType) {
      setError(kind === "photo" ? "Please choose an image file." : "Please choose an image or PDF file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("File is over 5MB — please pick a smaller file.");
      return;
    }
    setUploading(true);
    try {
      onChange(await uploadStudentDocument(file));
    } catch {
      setError("Upload failed — check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  const isPdf = value.toLowerCase().includes(".pdf");
  const viewUrl = useSignedDocumentUrl(value);
  return (
    <Field label={label}>
      <div className="flex flex-wrap items-center gap-2">
        {viewUrl && !isPdf && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={viewUrl} alt={label} className="h-12 w-12 shrink-0 rounded-md border border-slate-200 object-cover dark:border-slate-700" />
        )}
        {value && viewUrl && (
          <a href={viewUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-teal-600 hover:underline">
            View{isPdf ? " PDF" : ""}
          </a>
        )}
        <label className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-teal-500 dark:border-slate-600 dark:text-slate-300">
          <Icon name={uploading ? "progress_activity" : "upload_file"} className={`h-4 w-4 ${uploading ? "animate-spin" : ""}`} />
          {uploading ? "Uploading…" : value ? "Replace" : "Upload"}
          <input
            type="file"
            accept={kind === "photo" ? "image/*" : "image/*,application/pdf"}
            className="sr-only"
            onChange={onFile}
            disabled={uploading}
          />
        </label>
        {value && (
          <Button type="button" variant="ghost" onClick={() => onChange("")} aria-label={`Remove ${label}`}>
            <Icon name="delete" className="h-4 w-4" />
          </Button>
        )}
      </div>
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-xs font-medium text-rose-700 dark:text-rose-300">{error}</p>}
    </Field>
  );
}

export function StudentDocumentsFields({
  form,
  set,
}: {
  form: Record<string, string>;
  set: (key: StudentDocumentKey, value: string) => void;
}) {
  return (
    <fieldset className="space-y-4">
      <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        Documents &amp; Identity (optional)
      </legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {STUDENT_IDENTITY_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <Input
              type={f.kind === "date" ? "date" : "text"}
              placeholder={f.placeholder}
              value={form[f.key] ?? ""}
              onChange={(e) => set(f.key as StudentDocumentKey, e.target.value)}
            />
          </Field>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {STUDENT_DOCUMENT_FIELDS.map((f) => (
          <DocumentUpload
            key={f.key}
            label={f.label}
            hint={f.hint}
            kind={f.kind}
            value={form[f.key] ?? ""}
            onChange={(url) => set(f.key as StudentDocumentKey, url)}
          />
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Documents are stored with the student record. New uploads are private
        (authenticated) files opened through a signed link for signed-in
        staff; documents uploaded before this change stay at their old links
        until they are re-uploaded.
      </p>
    </fieldset>
  );
}

export function StudentDocumentsView({
  student,
}: {
  student: Record<string, unknown>;
}) {
  if (!hasStudentDocuments(student)) return null;
  const identity = STUDENT_IDENTITY_FIELDS.filter(
    (f) => typeof student[f.key] === "string" && (student[f.key] as string).trim()
  );
  const docs = STUDENT_DOCUMENT_FIELDS.filter(
    (f) => typeof student[f.key] === "string" && (student[f.key] as string).trim()
  );
  return (
    <Card className="p-6 sm:col-span-2">
      <h2 className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Documents &amp; Identity
      </h2>
      {identity.map((f) => (
        <div key={f.key} className="flex items-center justify-between border-b border-slate-200 py-2.5 last:border-0 dark:border-slate-700">
          <span className="text-sm text-slate-500">{f.label}</span>
          <span className="text-right text-sm font-medium text-slate-900 dark:text-slate-100">
            {student[f.key] as string}
          </span>
        </div>
      ))}
      {docs.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {docs.map((f) => (
            <DocumentTile key={f.key} label={f.label} value={student[f.key] as string} />
          ))}
        </div>
      )}
    </Card>
  );
}

function DocumentTile({ label, value }: { label: string; value: string }) {
  const url = useSignedDocumentUrl(value);
  const isPdf = value.toLowerCase().includes(".pdf");
  if (!url) {
    return (
      <span className="block">
        <span className="grid h-24 place-items-center rounded-md border border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800">
          <Icon name="attach_file" className="h-8 w-8" />
        </span>
        <span className="mt-1 block text-xs font-medium text-slate-500">{label}</span>
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="group block">
      {isPdf ? (
        <span className="grid h-24 place-items-center rounded-md border border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800">
          <Icon name="attach_file" className="h-8 w-8" />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label} className="h-24 w-full rounded-md border border-slate-200 object-cover dark:border-slate-700" />
      )}
      <span className="mt-1 block text-xs font-medium text-teal-600 group-hover:underline">
        {label}
      </span>
    </a>
  );
}
