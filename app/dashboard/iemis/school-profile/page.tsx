"use client";

/** IEMIS school profile form → Firestore iemis_profile/school (admin-only). */
import { useEffect, useState } from "react";
import {
  currentBsYear, IEMIS_LEVELS, isValidBsDate, LEVEL_BANDS, levelLabel,
  NEPAL_PROVINCES,
} from "@/lib/iemis";
import type { IemisLevel, IemisSchoolProfile } from "@/lib/iemis";
import {
  Alert, Button, Card, FormField, Input, PageHeader, Select, Skeleton,
} from "@/components/ui";
import {
  IEMIS_COLLECTIONS, IemisGate, IemisNav, numOrUndef, saveIemisDoc,
  SessionSelect, strOrUndef, useIemisData, useIemisSession,
} from "@/components/iemis/shared";

type Form = Record<string, string>;

function toForm(p: IemisSchoolProfile | null): Form {
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  return {
    iemisCode: s(p?.iemisCode), schoolName: s(p?.schoolName),
    schoolType: s(p?.schoolType), managementType: s(p?.managementType),
    establishedYearBs: s(p?.establishedYearBs),
    registrationNumber: s(p?.registrationNumber),
    registrationDateBs: s(p?.registrationDateBs),
    province: s(p?.province), district: s(p?.district),
    localLevel: s(p?.localLevel), ward: s(p?.ward), tole: s(p?.tole),
    gpsLat: s(p?.gpsLat), gpsLng: s(p?.gpsLng),
    phone: s(p?.phone), email: s(p?.email), website: s(p?.website),
    headTeacherName: s(p?.headTeacherName),
    headTeacherPhone: s(p?.headTeacherPhone),
    mediumOfInstruction: s(p?.mediumOfInstruction), shifts: s(p?.shifts),
    ecedType: s(p?.eced?.type), ecedFacilitators: s(p?.eced?.facilitators),
    ecedFacilitatorTrained: s(p?.eced?.facilitatorTrained),
    ecedRooms: s(p?.eced?.rooms),
    smcFormedDateBs: s(p?.management?.smcFormedDateBs),
    ptaFormedDateBs: s(p?.management?.ptaFormedDateBs),
    socialAuditDateBs: s(p?.management?.socialAuditDateBs),
  };
}

function ProfileForm({ email }: { email: string }) {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const [form, setForm] = useState<Form>({});
  const [levels, setLevels] = useState<IemisLevel[]>([]);
  const [positions, setPositions] = useState<Record<string, { approved: string; filled: string }>>({});
  // Tri-state flags: "" = not recorded, "yes"/"no" = explicit answer.
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data.loading) return;
    setForm(toForm(data.profile));
    setLevels(data.profile?.levelsOffered ?? []);
    const tri = (v: boolean | undefined) => v === undefined ? "" : v ? "yes" : "no";
    setFlags({
      hasEced: tri(data.profile?.eced?.hasEced),
      socialAuditDone: tri(data.profile?.management?.socialAuditDone),
      schoolImprovementPlan: tri(data.profile?.management?.schoolImprovementPlan),
    });
    const pos: typeof positions = {};
    for (const band of LEVEL_BANDS) {
      const hit = data.profile?.teacherPositions?.find((x) => x.band === band);
      pos[band] = {
        approved: hit ? String(hit.approved) : "",
        filled: hit ? String(hit.filled) : "",
      };
    }
    setPositions(pos);
    // Sync once per load; edits are local until Save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const field = (
    key: string, label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <FormField label={label} htmlFor={`profile-${key}`}>
      <Input id={`profile-${key}`} value={form[key] ?? ""} onChange={set(key)} {...props} />
    </FormField>
  );

  async function save() {
    const countFields: [string, string][] = [
      ["establishedYearBs", "Established year (BS)"],
      ["ward", "Ward number"], ["shifts", "Number of shifts"],
      ["ecedFacilitators", "ECED facilitators"],
      ["ecedFacilitatorTrained", "Trained facilitators"],
      ["ecedRooms", "ECED rooms"],
    ];
    for (const [key, label] of countFields) {
      const v = (form[key] ?? "").trim();
      if (v && (!Number.isInteger(Number(v)) || Number(v) < 0)) {
        setError(`${label} must be a non-negative whole number.`);
        return;
      }
    }
    const ward = numOrUndef(form.ward ?? "");
    if (ward !== undefined && (ward < 1 || ward > 35)) {
      setError("Ward number must be between 1 and 35.");
      return;
    }
    const established = numOrUndef(form.establishedYearBs ?? "");
    if (established !== undefined
      && (established < 1900 || established > currentBsYear() + 1)) {
      setError(`Established year must be a BS year up to ${currentBsYear()}.`);
      return;
    }
    for (const [key, label] of [
      ["registrationDateBs", "Registration date"],
      ["smcFormedDateBs", "SMC formed date"],
      ["ptaFormedDateBs", "PTA formed date"],
      ["socialAuditDateBs", "Social audit date"],
    ] as [string, string][]) {
      const v = (form[key] ?? "").trim();
      if (v && !isValidBsDate(v)) {
        setError(`${label} "${v}" is not a real BS date (YYYY-MM-DD).`);
        return;
      }
    }
    const lat = numOrUndef(form.gpsLat ?? "");
    const lng = numOrUndef(form.gpsLng ?? "");
    if ((lat === undefined) !== (lng === undefined)
      || (lat !== undefined && (lat < 26 || lat > 31))
      || (lng !== undefined && (lng < 80 || lng > 89))) {
      setError("GPS must be a latitude (26-31) and longitude (80-89) pair within Nepal, or both blank.");
      return;
    }
    if ((numOrUndef(form.ecedFacilitatorTrained ?? "") ?? 0)
      > (numOrUndef(form.ecedFacilitators ?? "") ?? 0)
      && form.ecedFacilitators?.trim()) {
      setError("Trained ECED facilitators cannot exceed total ECED facilitators.");
      return;
    }
    for (const band of LEVEL_BANDS) {
      for (const kind of ["approved", "filled"] as const) {
        const v = (positions[band]?.[kind] ?? "").trim();
        if (v && (!Number.isInteger(Number(v)) || Number(v) < 0)) {
          setError(`Teacher positions (${band}, ${kind}) must be non-negative whole numbers.`);
          return;
        }
      }
    }
    setSaving(true); setMessage(null); setError(null);
    const profile: IemisSchoolProfile = {
      iemisCode: strOrUndef(form.iemisCode ?? ""),
      schoolName: strOrUndef(form.schoolName ?? ""),
      schoolType: (strOrUndef(form.schoolType ?? "") as IemisSchoolProfile["schoolType"]),
      managementType: (strOrUndef(form.managementType ?? "") as IemisSchoolProfile["managementType"]),
      levelsOffered: levels,
      establishedYearBs: numOrUndef(form.establishedYearBs ?? ""),
      registrationNumber: strOrUndef(form.registrationNumber ?? ""),
      registrationDateBs: strOrUndef(form.registrationDateBs ?? ""),
      province: strOrUndef(form.province ?? ""),
      district: strOrUndef(form.district ?? ""),
      localLevel: strOrUndef(form.localLevel ?? ""),
      ward: numOrUndef(form.ward ?? ""),
      tole: strOrUndef(form.tole ?? ""),
      gpsLat: numOrUndef(form.gpsLat ?? ""),
      gpsLng: numOrUndef(form.gpsLng ?? ""),
      phone: strOrUndef(form.phone ?? ""),
      email: strOrUndef(form.email ?? ""),
      website: strOrUndef(form.website ?? ""),
      headTeacherName: strOrUndef(form.headTeacherName ?? ""),
      headTeacherPhone: strOrUndef(form.headTeacherPhone ?? ""),
      mediumOfInstruction: strOrUndef(form.mediumOfInstruction ?? ""),
      shifts: numOrUndef(form.shifts ?? ""),
      eced: {
        hasEced: flags.hasEced === "" || !flags.hasEced ? undefined : flags.hasEced === "yes",
        type: (strOrUndef(form.ecedType ?? "") as NonNullable<IemisSchoolProfile["eced"]>["type"]),
        facilitators: numOrUndef(form.ecedFacilitators ?? ""),
        facilitatorTrained: numOrUndef(form.ecedFacilitatorTrained ?? ""),
        rooms: numOrUndef(form.ecedRooms ?? ""),
      },
      management: {
        smcFormedDateBs: strOrUndef(form.smcFormedDateBs ?? ""),
        ptaFormedDateBs: strOrUndef(form.ptaFormedDateBs ?? ""),
        socialAuditDone: flags.socialAuditDone === "" || !flags.socialAuditDone ? undefined : flags.socialAuditDone === "yes",
        socialAuditDateBs: strOrUndef(form.socialAuditDateBs ?? ""),
        schoolImprovementPlan: flags.schoolImprovementPlan === "" || !flags.schoolImprovementPlan ? undefined : flags.schoolImprovementPlan === "yes",
      },
      teacherPositions: LEVEL_BANDS
        .filter((band) => positions[band]?.approved !== "" || positions[band]?.filled !== "")
        .map((band) => ({
          band,
          approved: numOrUndef(positions[band]?.approved ?? "") ?? 0,
          filled: numOrUndef(positions[band]?.filled ?? "") ?? 0,
        })),
    };
    try {
      await saveIemisDoc(IEMIS_COLLECTIONS.profile, "school", profile, email);
      setMessage("School profile saved.");
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? `Save failed: ${e.message}`
        : "Save failed. Check Firestore rules for iemis_profile.");
    } finally {
      setSaving(false);
    }
  }

  if (data.loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS school profile"
        description="School identity as registered with CEHRD. Enter the IEMIS school code only — never your portal password."
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis/school-profile" />
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      {message && <Alert type="success" message={message} />}
      {error && <Alert message={error} />}

      <Card className="space-y-5 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Identity &amp; location</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {field("iemisCode", "IEMIS school code (9 digits)", { inputMode: "numeric", autoComplete: "off" })}
          {field("schoolName", "School name")}
          <FormField label="School type" htmlFor="profile-schoolType">
            <Select id="profile-schoolType" value={form.schoolType ?? ""} onChange={set("schoolType")}>
              <option value="">Select…</option>
              <option value="community">Community (सामुदायिक)</option>
              <option value="institutional">Institutional / private (संस्थागत)</option>
              <option value="religious">Religious (धार्मिक)</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          <FormField label="Management type" htmlFor="profile-managementType">
            <Select id="profile-managementType" value={form.managementType ?? ""} onChange={set("managementType")}>
              <option value="">Select…</option>
              <option value="community_managed">Community-managed</option>
              <option value="government">Government</option>
              <option value="private_trust">Private trust</option>
              <option value="private_company">Private company</option>
              <option value="religious_trust">Religious trust</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          {field("establishedYearBs", "Established year (BS)", { type: "number", inputMode: "numeric", min: 1900 })}
          {field("registrationNumber", "Registration number")}
          {field("registrationDateBs", "Registration date (BS, YYYY-MM-DD)")}
          <FormField label="Province" htmlFor="profile-province">
            <Select id="profile-province" value={form.province ?? ""} onChange={set("province")}>
              <option value="">Select…</option>
              {NEPAL_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </FormField>
          {field("district", "District")}
          {field("localLevel", "Local level (municipality / rural municipality)")}
          {field("ward", "Ward number", { type: "number", inputMode: "numeric", min: 1, max: 35 })}
          {field("tole", "Tole / village")}
          {field("gpsLat", "GPS latitude", { inputMode: "decimal" })}
          {field("gpsLng", "GPS longitude", { inputMode: "decimal" })}
          {field("phone", "School phone", { type: "tel" })}
          {field("email", "School email", { type: "email" })}
          {field("website", "Website", { type: "url" })}
          {field("headTeacherName", "Head teacher / principal name")}
          {field("headTeacherPhone", "Head teacher phone", { type: "tel" })}
          {field("mediumOfInstruction", "Medium of instruction (Nepali / English / both)")}
          {field("shifts", "Number of shifts", { type: "number", inputMode: "numeric", min: 0 })}
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-on-surface-v2">
            Levels offered (approved)
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {IEMIS_LEVELS.map((level) => (
              <label key={level}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-on-surface-v2">
                <input
                  type="checkbox" className="h-5 w-5 accent-teal-700"
                  checked={levels.includes(level)}
                  onChange={(e) => setLevels((prev) => e.target.checked
                    ? [...prev, level] : prev.filter((l) => l !== level))}
                />
                {levelLabel(level)}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <Card className="space-y-5 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">ECED &amp; management</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label="School runs ECED / pre-primary" htmlFor="profile-flag-hasEced">
            <Select id="profile-flag-hasEced" value={flags.hasEced ?? ""}
              onChange={(e) => setFlags((f) => ({ ...f, hasEced: e.target.value }))}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </FormField>
          <FormField label="ECED type" htmlFor="profile-ecedType">
            <Select id="profile-ecedType" value={form.ecedType ?? ""} onChange={set("ecedType")}>
              <option value="">Select…</option>
              <option value="school_based">School-based</option>
              <option value="community_based">Community-based</option>
              <option value="private">Private</option>
              <option value="none">None</option>
            </Select>
          </FormField>
          {field("ecedFacilitators", "ECED facilitators", { type: "number", inputMode: "numeric", min: 0 })}
          {field("ecedFacilitatorTrained", "Trained facilitators", { type: "number", inputMode: "numeric", min: 0 })}
          {field("ecedRooms", "ECED rooms", { type: "number", inputMode: "numeric", min: 0 })}
          {field("smcFormedDateBs", "SMC formed date (BS)")}
          {field("ptaFormedDateBs", "PTA formed date (BS)")}
          <FormField label="Social audit done" htmlFor="profile-flag-socialAuditDone">
            <Select id="profile-flag-socialAuditDone" value={flags.socialAuditDone ?? ""}
              onChange={(e) => setFlags((f) => ({ ...f, socialAuditDone: e.target.value }))}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </FormField>
          {field("socialAuditDateBs", "Social audit date (BS)")}
          <FormField label="School Improvement Plan (SIP) prepared" htmlFor="profile-flag-schoolImprovementPlan">
            <Select id="profile-flag-schoolImprovementPlan" value={flags.schoolImprovementPlan ?? ""}
              onChange={(e) => setFlags((f) => ({ ...f, schoolImprovementPlan: e.target.value }))}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </FormField>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Teacher positions (approved / filled)
        </h2>
        <div className="space-y-3">
          {LEVEL_BANDS.map((band) => (
            <div key={band} className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_10rem]">
              <p className="text-sm font-medium text-on-surface-v2">{band}</p>
              <FormField label="Approved" htmlFor={`pos-approved-${band}`}>
                <Input id={`pos-approved-${band}`} type="number" inputMode="numeric" min={0}
                  value={positions[band]?.approved ?? ""}
                  onChange={(e) => setPositions((p) => ({
                    ...p, [band]: { ...p[band], approved: e.target.value },
                  }))} />
              </FormField>
              <FormField label="Filled" htmlFor={`pos-filled-${band}`}>
                <Input id={`pos-filled-${band}`} type="number" inputMode="numeric" min={0}
                  value={positions[band]?.filled ?? ""}
                  onChange={(e) => setPositions((p) => ({
                    ...p, [band]: { ...p[band], filled: e.target.value },
                  }))} />
              </FormField>
            </div>
          ))}
        </div>
        <Button onClick={save} loading={saving}>Save school profile</Button>
      </Card>
    </div>
  );
}

export default function IemisSchoolProfilePage() {
  return <IemisGate>{(email) => <ProfileForm email={email} />}</IemisGate>;
}
