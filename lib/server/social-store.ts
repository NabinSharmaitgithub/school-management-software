/**
 * Server-only Firestore access for the social module, via the same
 * service-account REST pattern as lib/server/notifications.ts (no
 * firebase-admin dependency). The service account bypasses Firestore rules,
 * which is why social_accounts / social_oauth_states / social_audit_logs can
 * be denied to every client in firestore.rules while routes still work.
 *
 * If the service account / project is not configured, socialDb() returns
 * null and callers must report not_configured — never fake success.
 */
import { createHash, createSign, randomBytes } from "crypto";
import { serviceAccount, serverProjectId } from "@/lib/server/notifications";

let tokenCache: { token: string; expiresAt: number } | null = null;

async function googleAccessToken(): Promise<string | null> {
  const sa = serviceAccount();
  if (!sa) return null;
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
  } | null;
  if (!data?.access_token) return null;
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

// ---------- Firestore REST value codec (mirrors notifications.ts) ----------

type FsValue = Record<string, unknown>;

function encodeValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number")
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object") {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== undefined)
            .map(([k, x]) => [k, encodeValue(x)])
        ),
      },
    };
  }
  return { stringValue: String(v) };
}

function decodeValue(v: FsValue | undefined): unknown {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) {
    const values = (v.arrayValue as { values?: FsValue[] })?.values ?? [];
    return values.map(decodeValue);
  }
  if ("mapValue" in v) {
    const fields = (v.mapValue as { fields?: Record<string, FsValue> })?.fields ?? {};
    return Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decodeValue(x)]));
  }
  return undefined;
}

export type FsDoc = { id: string; [key: string]: unknown };

/** Firestore REST failure. Callers must surface this honestly — a store
 *  error is not "not connected" / "no posts". */
export class SocialStoreError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function decodeDoc(doc: { name?: string; fields?: Record<string, FsValue> }): FsDoc {
  const id = (doc.name ?? "").split("/").pop() ?? "";
  const out: FsDoc = { id };
  for (const [k, v] of Object.entries(doc.fields ?? {})) out[k] = decodeValue(v);
  out.id = id; // a stored `id` field must never redirect a later patch
  return out;
}

function encodeFields(data: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, encodeValue(v)])
  );
}

export class SocialDb {
  constructor(
    private token: string,
    private projectId: string
  ) {}

  private base() {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents`;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response | null> {
    return fetch(`${this.base()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    }).catch(() => null);
  }

  async get(collection: string, id: string): Promise<FsDoc | null> {
    const found = await this.getWithUpdateTime(collection, id);
    return found?.doc ?? null;
  }

  /** Like get(), plus the document updateTime for preconditioned writes
   *  (publish claim). Null only on a real 404; other failures throw. */
  async getWithUpdateTime(
    collection: string,
    id: string
  ): Promise<{ doc: FsDoc; updateTime: string } | null> {
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}`);
    if (!res) throw new SocialStoreError(0, `Firestore read ${collection} failed (network).`);
    if (res.status === 404) return null;
    if (!res.ok)
      throw new SocialStoreError(res.status, `Firestore read ${collection} failed (${res.status}).`);
    const raw = (await res.json()) as { updateTime?: string };
    return { doc: decodeDoc(raw as never), updateTime: raw.updateTime ?? "" };
  }

  async list(collection: string, max = 500): Promise<FsDoc[]> {
    const out: FsDoc[] = [];
    let pageToken = "";
    while (out.length < max) {
      const qs = new URLSearchParams({ pageSize: "300" });
      if (pageToken) qs.set("pageToken", pageToken);
      const res = await this.call(`/${collection}?${qs}`);
      if (!res)
        throw new SocialStoreError(0, `Firestore list ${collection} failed (network).`);
      if (!res.ok)
        throw new SocialStoreError(
          res.status,
          `Firestore list ${collection} failed (${res.status}).`
        );
      const data = (await res.json().catch(() => null)) as {
        documents?: never[];
        nextPageToken?: string;
      } | null;
      for (const d of data?.documents ?? []) out.push(decodeDoc(d));
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  /** Create or fully replace a document. */
  async set(collection: string, id: string, data: Record<string, unknown>) {
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ fields: encodeFields(data) }),
    });
    if (!res?.ok) throw new Error(`Firestore write ${collection} failed (${res?.status})`);
  }

  /** Patch only the given fields (updateMask). With preconditionUpdateTime
   *  the write only lands if the document is unchanged since that read —
   *  the publish claim. A lost race throws SocialStoreError(412). */
  async patch(
    collection: string,
    id: string,
    data: Record<string, unknown>,
    preconditionUpdateTime?: string
  ) {
    const qs = new URLSearchParams();
    for (const k of Object.keys(data)) qs.append("updateMask.fieldPaths", k);
    if (preconditionUpdateTime)
      qs.set("currentDocument.updateTime", preconditionUpdateTime);
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}?${qs}`, {
      method: "PATCH",
      body: JSON.stringify({ fields: encodeFields(data) }),
    });
    if (!res)
      throw new SocialStoreError(0, `Firestore patch ${collection} failed (network).`);
    if (!res.ok)
      throw new SocialStoreError(
        res.status,
        `Firestore patch ${collection} failed (${res.status}).`
      );
  }

  async delete(collection: string, id: string): Promise<boolean> {
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return Boolean(res?.ok);
  }
}

/** Admin Firestore handle, or null when the service account is absent. */
export async function socialDb(): Promise<SocialDb | null> {
  const projectId = serverProjectId();
  if (!projectId) return null;
  const token = await googleAccessToken();
  return token ? new SocialDb(token, projectId) : null;
}

export function socialServerConfigured(): boolean {
  return Boolean(serviceAccount() && serverProjectId());
}

// ---------- audit log (append-only; client write denied in rules) ----------

export type SocialAuditEntry = {
  action: string;
  platform?: string;
  post_id?: string;
  actor_uid: string;
  actor_email: string;
  detail?: string;
};

/** Best-effort audit write; a failed audit must not mask the real outcome,
 *  but the caller still gets told whether it landed. Never log tokens. */
export async function auditSocial(
  db: SocialDb,
  entry: SocialAuditEntry
): Promise<boolean> {
  try {
    const id = `${Date.now().toString(36)}_${randomBytes(9).toString("base64url")}`;
    await db.set("social_audit_logs", id, {
      ...entry,
      detail: entry.detail?.slice(0, 500),
      created_at: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

// ---------- OAuth state (CSRF) ----------

export function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

export function newOAuthState(): string {
  return randomBytes(32).toString("base64url");
}
