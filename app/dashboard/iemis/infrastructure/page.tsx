"use client";

/** IEMIS infrastructure inventory per session → iemis_infrastructure/{session}. */
import { useEffect, useState } from "react";
import type { IemisInfrastructure } from "@/lib/iemis";
import {
  Alert, Button, Card, FormField, Input, PageHeader, Select, Skeleton,
} from "@/components/ui";
import {
  IEMIS_COLLECTIONS, IemisGate, IemisNav, numOrUndef, saveIemisDoc,
  SessionSelect, strOrUndef, useIemisData, useIemisSession,
} from "@/components/iemis/shared";

const NUM_FIELDS: [keyof IemisInfrastructure, string][] = [
  ["landAreaSqm", "Land area (sq m)"],
  ["buildings", "Buildings"],
  ["classroomsTotal", "Classrooms (total)"],
  ["classroomsUsable", "Classrooms (usable)"],
  ["classroomsEcEd", "ECED rooms"],
  ["roomsOffice", "Office rooms"],
  ["roomsStore", "Store rooms"],
  ["toiletsGirls", "Toilets — girls"],
  ["toiletsBoys", "Toilets — boys"],
  ["toiletsTeachers", "Toilets — teachers"],
  ["toiletsAccessible", "Toilets — accessible (disability-friendly)"],
  ["libraryBooks", "Library books"],
  ["computersTotal", "Computers (total)"],
  ["computersWorking", "Computers (working)"],
  ["playgroundAreaSqm", "Playground area (sq m)"],
];
const BOOL_FIELDS: [keyof IemisInfrastructure, string][] = [
  ["drinkingWaterSafe", "Safe drinking water"],
  ["handwashingFacility", "Handwashing facility"],
  ["library", "Library"],
  ["scienceLab", "Science lab"],
  ["computerLab", "Computer / IT lab"],
  ["internet", "Internet connection"],
  ["electricity", "Electricity"],
  ["playground", "Playground"],
  ["furnitureAdequate", "Furniture adequate"],
  ["rampAccessible", "Ramp / accessible entry"],
  ["eiePlan", "EiE / disaster preparedness plan"],
  ["firstAidKit", "First-aid kit"],
  ["fireExtinguisher", "Fire extinguisher"],
];

function InfrastructureForm({ email }: { email: string }) {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const [nums, setNums] = useState<Record<string, string>>({});
  // Tri-state per facility: "" = not recorded, "yes"/"no" = explicit answer.
  // Untouched facilities are never saved as false.
  const [bools, setBools] = useState<Record<string, string>>({});
  const [waterSource, setWaterSource] = useState("");
  const [boundaryWall, setBoundaryWall] = useState("");
  const [buildingDamage, setBuildingDamage] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data.loading) return;
    const infra = data.infrastructure;
    const n: Record<string, string> = {};
    for (const [key] of NUM_FIELDS) {
      const v = infra?.[key];
      n[key] = typeof v === "number" ? String(v) : "";
    }
    setNums(n);
    const b: Record<string, string> = {};
    for (const [key] of BOOL_FIELDS) {
      const v = infra?.[key];
      b[key] = v === undefined ? "" : v ? "yes" : "no";
    }
    setBools(b);
    setWaterSource(infra?.waterSource ?? "");
    setBoundaryWall(infra?.boundaryWall ?? "");
    setBuildingDamage(infra?.buildingDamage ?? "");
    // Sync once per load/session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  async function save() {
    const invalid = NUM_FIELDS.filter(([key]) => {
      const v = (nums[key] ?? "").trim();
      if (v === "") return false;
      const n = Number(v);
      const isArea = key === "landAreaSqm" || key === "playgroundAreaSqm";
      return !Number.isFinite(n) || n < 0 || (!isArea && !Number.isInteger(n));
    });
    if (invalid.length) {
      setError(`Counts cannot be negative or fractional: ${invalid.map(([, label]) => label).join(", ")}.`);
      return;
    }
    const num = (key: string) => numOrUndef(nums[key] ?? "");
    if ((num("classroomsUsable") ?? 0) > (num("classroomsTotal") ?? 0)
      && num("classroomsTotal") !== undefined) {
      setError("Usable classrooms cannot exceed total classrooms.");
      return;
    }
    if ((num("computersWorking") ?? 0) > (num("computersTotal") ?? 0)
      && num("computersTotal") !== undefined) {
      setError("Working computers cannot exceed total computers.");
      return;
    }
    setSaving(true); setMessage(null); setError(null);
    const infra: IemisInfrastructure = {
      session,
      waterSource: strOrUndef(waterSource) as IemisInfrastructure["waterSource"],
      boundaryWall: strOrUndef(boundaryWall) as IemisInfrastructure["boundaryWall"],
      buildingDamage: strOrUndef(buildingDamage) as IemisInfrastructure["buildingDamage"],
    };
    for (const [key] of NUM_FIELDS) {
      (infra as Record<string, unknown>)[key] = numOrUndef(nums[key] ?? "");
    }
    for (const [key] of BOOL_FIELDS) {
      (infra as Record<string, unknown>)[key] =
        bools[key] === "" || bools[key] === undefined
          ? undefined
          : bools[key] === "yes";
    }
    try {
      await saveIemisDoc(IEMIS_COLLECTIONS.infrastructure, session, infra, email);
      setMessage(`Infrastructure saved for session ${session} BS.`);
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? `Save failed: ${e.message}`
        : "Save failed. Check Firestore rules for iemis_infrastructure.");
    } finally {
      setSaving(false);
    }
  }

  if (data.loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS infrastructure"
        description={`Classrooms, toilets by gender, water, library, science/IT labs, ICT, playground and damage/EiE readiness for session ${session} BS.`}
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis/infrastructure" />
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      {message && <Alert type="success" message={message} />}
      {error && <Alert message={error} />}

      <Card className="space-y-5 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Counts</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NUM_FIELDS.map(([key, label]) => (
            <FormField key={key} label={label} htmlFor={`infra-${key}`}>
              <Input id={`infra-${key}`} type="number" inputMode="numeric" min={0} step="any"
                value={nums[key] ?? ""}
                onChange={(e) => setNums((n) => ({ ...n, [key]: e.target.value }))} />
            </FormField>
          ))}
          <FormField label="Drinking water source" htmlFor="infra-waterSource">
            <Select id="infra-waterSource" value={waterSource}
              onChange={(e) => setWaterSource(e.target.value)}>
              <option value="">Select…</option>
              <option value="piped">Piped supply</option>
              <option value="tubewell">Tube well / hand pump</option>
              <option value="well">Well / spring</option>
              <option value="jar">Jar / bottled</option>
              <option value="none">None</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          <FormField label="Boundary wall / fencing" htmlFor="infra-boundaryWall">
            <Select id="infra-boundaryWall" value={boundaryWall}
              onChange={(e) => setBoundaryWall(e.target.value)}>
              <option value="">Select…</option>
              <option value="full">Full</option>
              <option value="partial">Partial</option>
              <option value="none">None</option>
            </Select>
          </FormField>
          <FormField label="Building damage (disaster/EiE)" htmlFor="infra-buildingDamage">
            <Select id="infra-buildingDamage" value={buildingDamage}
              onChange={(e) => setBuildingDamage(e.target.value)}>
              <option value="">Select…</option>
              <option value="none">None</option>
              <option value="minor">Minor damage</option>
              <option value="major">Major damage</option>
              <option value="destroyed">Destroyed / unusable</option>
            </Select>
          </FormField>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Facilities available</h2>
        <p className="text-sm text-muted">
          Answer Yes or No for each facility; leave &ldquo;Not recorded&rdquo;
          only when it has not been checked yet.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BOOL_FIELDS.map(([key, label]) => (
            <FormField key={key} label={label} htmlFor={`infra-bool-${key}`}>
              <Select id={`infra-bool-${key}`} value={bools[key] ?? ""}
                onChange={(e) => setBools((b) => ({ ...b, [key]: e.target.value }))}>
                <option value="">Not recorded</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </Select>
            </FormField>
          ))}
        </div>
        <Button onClick={save} loading={saving}>
          Save infrastructure ({session} BS)
        </Button>
      </Card>
    </div>
  );
}

export default function IemisInfrastructurePage() {
  return <IemisGate>{(email) => <InfrastructureForm email={email} />}</IemisGate>;
}
