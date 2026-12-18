/**
 * Server-side Firebase ID-token verification without firebase-admin.
 *
 * The token is verified with Google's Identity Toolkit `accounts:lookup`
 * endpoint (signature, expiry and revocation are checked by Google), then
 * the caller's provisioned role is read from Firestore as the caller
 * (users/{uid}, falling back to legacy users/{email} for verified emails,
 * then to a `role` custom claim). Same pattern as the Cloudinary sign route.
 */

export type VerifiedUser = {
  uid: string;
  email: string;
  emailVerified: boolean;
  customRole: string;
  role: string | null;
  student_id?: string;
  student_ids?: string[];
  staff_id?: string;
};

export function firebaseServerConfig() {
  return {
    apiKey: process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
    projectId:
      process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  };
}

async function lookupUser(idToken: string, apiKey: string, projectId: string) {
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    if (typeof payload.iat !== "number" || payload.iat > now + 300) return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
  } catch {
    return null;
  }
  let res: Response;
  try {
    res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    users?: Array<Record<string, unknown>>;
  } | null;
  const user = data?.users?.[0];
  if (!user || typeof user.localId !== "string" || user.disabled === true) return null;
  let customRole = "";
  if (typeof user.customAttributes === "string") {
    try {
      const claims = JSON.parse(user.customAttributes) as Record<string, unknown>;
      if (typeof claims.role === "string") customRole = claims.role;
    } catch {
      /* ignore malformed claims */
    }
  }
  return {
    uid: user.localId,
    email: typeof user.email === "string" ? user.email : "",
    emailVerified: user.emailVerified === true,
    customRole,
  };
}

type FsFields = Record<string, Record<string, unknown>>;

export function fsString(fields: FsFields | undefined, key: string): string | undefined {
  const v = fields?.[key]?.stringValue;
  return typeof v === "string" ? v : undefined;
}

async function fetchUserRecord(
  idToken: string,
  projectId: string,
  docId: string
): Promise<FsFields | null> {
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
        `/databases/(default)/documents/users/${encodeURIComponent(docId)}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }
    );
    if (!res.ok) return null;
    const doc = (await res.json().catch(() => null)) as { fields?: FsFields } | null;
    return doc?.fields ?? null;
  } catch {
    return null;
  }
}

/** Doc ids to try for a provisioned record, in order. Email-keyed ids
 *  are only trusted for verified emails, and both the exact-case and
 *  lowercase forms are tried (provisioning often lowercases). */
export function provisionedDocIds(
  uid: string,
  email: string,
  emailVerified: boolean
): string[] {
  const ids = [uid];
  if (email && emailVerified) {
    ids.push(email);
    if (email.toLowerCase() !== email) ids.push(email.toLowerCase());
  }
  return ids;
}

export function hasUsableRole(fields: FsFields | null | undefined): boolean {
  return ["Admin", "Teacher", "Student", "Parent"].includes(
    fsString(fields ?? undefined, "role") ?? ""
  );
}

/** Verify the bearer token and resolve the provisioned identity, or null. */
export async function verifyCaller(
  authHeader: string | null
): Promise<VerifiedUser | null> {
  const { apiKey, projectId } = firebaseServerConfig();
  if (!apiKey || !projectId) return null;
  const idToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!idToken || idToken.length > 8192) return null;
  const user = await lookupUser(idToken, apiKey, projectId);
  if (!user) return null;

  // Provisioned record resolution, identical to the client
  // (getUserByEmail) and firestore.rules me(): users/{uid} first, then
  // legacy email-keyed docs — exact case, then lowercase (admins often
  // provision lowercase ids while the auth email keeps its case). A uid
  // doc without a usable role falls through to the email record instead
  // of shadowing it.
  let fields: FsFields | null = null;
  for (const docId of provisionedDocIds(user.uid, user.email, user.emailVerified)) {
    const found = await fetchUserRecord(idToken, projectId, docId);
    if (found) fields = { ...(fields ?? {}), ...found };
    if (hasUsableRole(fields)) break;
  }
  const studentIdsRaw = fields?.student_ids?.arrayValue as
    | { values?: Array<{ stringValue?: string }> }
    | undefined;
  return {
    ...user,
    role: fsString(fields ?? undefined, "role") ?? (user.customRole || null),
    student_id: fsString(fields ?? undefined, "student_id"),
    student_ids: studentIdsRaw?.values
      ?.map((v) => v.stringValue)
      .filter((v): v is string => typeof v === "string"),
    staff_id: fsString(fields ?? undefined, "staff_id"),
  };
}

export function bearerToken(authHeader: string | null): string {
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}
