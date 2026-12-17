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
  const [bools, setBools] = useState<Record<string, boolean>>({});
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
    const b: Record<string, boolean> = {};
    for (const [key] of BOOL_FIELDS) b[key] = Boolean(infra?.[key]);
    setBools(b);
    setWaterSource(infra?.waterSource ?? "");
    setBoundaryWall(infra?.boundaryWall ?? "");
    setBuildingDamage(infra?.buildingDamage ?? "");
    // Sync once per load/session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  async function save() {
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
      (infra as Record<string, unknown>)[key] = Boolean(bools[key]);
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
        <h2 className="text-base font-bold text-on-surface">Counts</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NUM_FIELDS.map(([key, label]) => (
            <FormField key={key} label={label} htmlFor={`infra-${key}`}>
              <Input id={`infra-${key}`} inputMode="numeric" min={0}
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
        <h2 className="text-base font-bold text-on-surface">Facilities available</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {BOOL_FIELDS.map(([key, label]) => (
            <label key={key}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-on-surface-v2">
              <input type="checkbox" className="h-5 w-5 accent-teal-700"
                checked={Boolean(bools[key])}
                onChange={(e) => setBools((b) => ({ ...b, [key]: e.target.checked }))} />
              {label}
            </label>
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
