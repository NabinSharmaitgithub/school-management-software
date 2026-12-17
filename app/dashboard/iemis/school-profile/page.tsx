"use client";

/** IEMIS school profile form → Firestore iemis_profile/school (admin-only). */
import { useEffect, useState } from "react";
import {
  IEMIS_LEVELS, LEVEL_BANDS, levelLabel, NEPAL_PROVINCES,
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
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data.loading) return;
    setForm(toForm(data.profile));
    setLevels(data.profile?.levelsOffered ?? []);
    setFlags({
      hasEced: Boolean(data.profile?.eced?.hasEced),
      socialAuditDone: Boolean(data.profile?.management?.socialAuditDone),
      schoolImprovementPlan: Boolean(data.profile?.management?.schoolImprovementPlan),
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
        hasEced: flags.hasEced,
        type: (strOrUndef(form.ecedType ?? "") as NonNullable<IemisSchoolProfile["eced"]>["type"]),
        facilitators: numOrUndef(form.ecedFacilitators ?? ""),
        facilitatorTrained: numOrUndef(form.ecedFacilitatorTrained ?? ""),
        rooms: numOrUndef(form.ecedRooms ?? ""),
      },
      management: {
        smcFormedDateBs: strOrUndef(form.smcFormedDateBs ?? ""),
        ptaFormedDateBs: strOrUndef(form.ptaFormedDateBs ?? ""),
        socialAuditDone: flags.socialAuditDone,
        socialAuditDateBs: strOrUndef(form.socialAuditDateBs ?? ""),
        schoolImprovementPlan: flags.schoolImprovementPlan,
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
        <h2 className="text-base font-bold text-on-surface">Identity &amp; location</h2>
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
          {field("establishedYearBs", "Established year (BS)", { inputMode: "numeric" })}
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
          {field("ward", "Ward number", { inputMode: "numeric" })}
          {field("tole", "Tole / village")}
          {field("gpsLat", "GPS latitude", { inputMode: "decimal" })}
          {field("gpsLng", "GPS longitude", { inputMode: "decimal" })}
          {field("phone", "School phone", { type: "tel" })}
          {field("email", "School email", { type: "email" })}
          {field("website", "Website", { type: "url" })}
          {field("headTeacherName", "Head teacher / principal name")}
          {field("headTeacherPhone", "Head teacher phone", { type: "tel" })}
          {field("mediumOfInstruction", "Medium of instruction (Nepali / English / both)")}
          {field("shifts", "Number of shifts", { inputMode: "numeric" })}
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
        <h2 className="text-base font-bold text-on-surface">ECED &amp; management</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex min-h-11 items-center gap-2 text-sm text-on-surface-v2">
            <input type="checkbox" className="h-5 w-5 accent-teal-700"
              checked={Boolean(flags.hasEced)}
              onChange={(e) => setFlags((f) => ({ ...f, hasEced: e.target.checked }))} />
            School runs ECED / pre-primary
          </label>
          <FormField label="ECED type" htmlFor="profile-ecedType">
            <Select id="profile-ecedType" value={form.ecedType ?? ""} onChange={set("ecedType")}>
              <option value="">Select…</option>
              <option value="school_based">School-based</option>
              <option value="community_based">Community-based</option>
              <option value="private">Private</option>
              <option value="none">None</option>
            </Select>
          </FormField>
          {field("ecedFacilitators", "ECED facilitators", { inputMode: "numeric" })}
          {field("ecedFacilitatorTrained", "Trained facilitators", { inputMode: "numeric" })}
          {field("ecedRooms", "ECED rooms", { inputMode: "numeric" })}
          {field("smcFormedDateBs", "SMC formed date (BS)")}
          {field("ptaFormedDateBs", "PTA formed date (BS)")}
          <label className="flex min-h-11 items-center gap-2 text-sm text-on-surface-v2">
            <input type="checkbox" className="h-5 w-5 accent-teal-700"
              checked={Boolean(flags.socialAuditDone)}
              onChange={(e) => setFlags((f) => ({ ...f, socialAuditDone: e.target.checked }))} />
            Social audit done
          </label>
          {field("socialAuditDateBs", "Social audit date (BS)")}
          <label className="flex min-h-11 items-center gap-2 text-sm text-on-surface-v2">
            <input type="checkbox" className="h-5 w-5 accent-teal-700"
              checked={Boolean(flags.schoolImprovementPlan)}
              onChange={(e) => setFlags((f) => ({ ...f, schoolImprovementPlan: e.target.checked }))} />
            School Improvement Plan (SIP) prepared
          </label>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-bold text-on-surface">
          Teacher positions (approved / filled)
        </h2>
        <div className="space-y-3">
          {LEVEL_BANDS.map((band) => (
            <div key={band} className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_10rem]">
              <p className="text-sm font-medium text-on-surface-v2">{band}</p>
              <FormField label="Approved" htmlFor={`pos-approved-${band}`}>
                <Input id={`pos-approved-${band}`} inputMode="numeric"
                  value={positions[band]?.approved ?? ""}
                  onChange={(e) => setPositions((p) => ({
                    ...p, [band]: { ...p[band], approved: e.target.value },
                  }))} />
              </FormField>
              <FormField label="Filled" htmlFor={`pos-filled-${band}`}>
                <Input id={`pos-filled-${band}`} inputMode="numeric"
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
