"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getSchoolSettings,
  updateSchoolSettings,
  listFeeStructures,
  addFeeStructure,
  updateFeeStructure,
  deleteFeeStructure,
  listClasses,
  uploadSchoolLogo,
  listUsers,
  listStudents,
  setUserStudents,
} from "@/lib/data";
import type { SchoolSettings, FeeStructure, FeeItem, UserRecord, Student } from "@/lib/data";
import {
  BookOpen,
  Bus,
  CirclePlus,
  FlaskConical,
  Library,
  NotebookPen,
  Pencil,
  Plus,
  ReceiptText,
  Settings as SettingsIcon,
  Trash2,
  Upload,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { todayLocal } from "@/lib/utils";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusPill,
  Tabs,
  Toast,
} from "@/components/ui";

type Tab = "general" | "fees";

const TIMEZONES = [
  { value: "Asia/Kathmandu", label: "Asia/Kathmandu (GMT+05:45) Nepal" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata (GMT+05:30) India" },
  { value: "UTC", label: "UTC" },
];

const emptyFeeItem = (): FeeItem => ({ name: "", kind: "Tuition Fee", amount: 0, frequency: "Monthly" });
const emptyStructure = () => ({ class_id: "", name: "", academic_year: "", fees: [emptyFeeItem()] });

const FREQ_MULT: Record<FeeItem["frequency"], number> = { Monthly: 12, Quarterly: 4, Annual: 1 };

const KIND_ICONS: Record<string, LucideIcon> = {
  "Tuition Fee": BookOpen,
  "Transport Fee": Bus,
  "Library Fee": Library,
  "Lab Fee": FlaskConical,
  "Exam Fee": NotebookPen,
  "Other": ReceiptText,
};

function annualTotal(fees: FeeItem[]) {
  return fees.reduce((s, f) => s + (f.amount || 0) * FREQ_MULT[f.frequency], 0);
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("general");
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [classes, setClasses] = useState<{ id: string; label: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState("");

  const [form, setForm] = useState({ school_name: "", school_address: "", timezone: "Asia/Kathmandu", currency: "NPR (रु)", fee_clearance_date: "", school_email: "", school_phone: "", school_website: "", school_motto: "", bank_name: "", pass_mark: "35", id_card_valid_months: "12" });
  const [logoName, setLogoName] = useState("");
  const [uploading, setUploading] = useState(false);

  const [year, setYear] = useState("");
  const [structOpen, setStructOpen] = useState(false);
  const [editing, setEditing] = useState<FeeStructure | null>(null);
  const [structForm, setStructForm] = useState(emptyStructure());
  const [yearFilter, setYearFilter] = useState("All Years");
  const [confirmDel, setConfirmDel] = useState("");
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [studentList, setStudentList] = useState<Student[]>([]);

  const load = async () => {
    try {
      const [s, fs, c, u, st] = await Promise.all([getSchoolSettings(), listFeeStructures(), listClasses(), listUsers(), listStudents()]);
      setSettings(s);
      setForm({ school_name: s.school_name, school_address: s.school_address, timezone: s.timezone, currency: "NPR (रु)", fee_clearance_date: s.fee_clearance_date ?? "", school_email: s.school_email ?? "", school_phone: s.school_phone ?? "", school_website: s.school_website ?? "", school_motto: s.school_motto ?? "", bank_name: s.bank_name ?? "", pass_mark: String(s.pass_mark ?? 35), id_card_valid_months: String(s.id_card_valid_months ?? 12) });
      setLogoName(s.logo_url ? "Logo uploaded" : "");
      setStructures(fs);
      setClasses(c.map((x) => ({ id: x.id, label: `${x.name} ${x.section}`.trim() })));
      setUsers(u);
      setStudentList(st);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const className = (id: string) => classes.find((c) => c.id === id)?.label ?? id;

  const yearOptions = useMemo(() => {
    const start = Number(todayLocal().slice(0, 4));
    const dynamic = [1, 0, -1, -2].map((o) => `${start + o}-${String((start + o + 1) % 100).padStart(2, "0")}`);
    return [...new Set([...dynamic, ...structures.map((s) => s.academic_year).filter(Boolean)])];
  }, [structures]);
  useEffect(() => { if (!year && yearOptions.length) setYear(yearOptions[1] ?? yearOptions[0]); }, [year, yearOptions]);

  const visibleStructures = useMemo(
    () => structures.filter((s) => yearFilter === "All Years" || s.academic_year === yearFilter),
    [structures, yearFilter]
  );

  async function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const url = await uploadSchoolLogo(file);
      setLogoName(file.name);
      setSettings((s) => (s ? { ...s, logo_url: url } : s));
      setSavedAt("Primary logo uploaded.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function onSaveGeneral(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.school_name.trim()) {
      setError("School name is required.");
      return;
    }
    try {
      const passMark = Number(form.pass_mark);
      const idMonths = Number(form.id_card_valid_months);
      if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) { setError("Pass mark must be between 0 and 100."); return; }
      if (!Number.isFinite(idMonths) || idMonths < 1 || idMonths > 60) { setError("ID card validity must be 1–60 months."); return; }
      await updateSchoolSettings({
        school_name: form.school_name.trim(),
        school_address: form.school_address.trim(),
        timezone: form.timezone,
        currency: "NPR (रु)",
        fee_clearance_date: form.fee_clearance_date,
        school_email: form.school_email.trim(),
        school_phone: form.school_phone.trim(),
        school_website: form.school_website.trim(),
        school_motto: form.school_motto.trim(),
        bank_name: form.bank_name.trim(),
        pass_mark: passMark,
        id_card_valid_months: idMonths,
      });
      setSettings((s) => (s ? { ...s, ...form, pass_mark: Number(form.pass_mark), id_card_valid_months: Number(form.id_card_valid_months) } : s));
      setSavedAt("General settings saved.");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function openCreate() {
    setError("");
    setEditing(null);
    setStructForm({ class_id: classes[0]?.id ?? "", name: "", academic_year: year, fees: [emptyFeeItem()] });
    setStructOpen(true);
  }

  function openEdit(s: FeeStructure) {
    setError("");
    setEditing(s);
    setStructForm({ class_id: s.class_id, name: s.name, academic_year: s.academic_year, fees: s.fees.length ? s.fees.map((f) => ({ ...f })) : [emptyFeeItem()] });
    setStructOpen(true);
  }

  async function onSaveStructure(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const fees = structForm.fees.filter((f) => f.name.trim());
    if (!structForm.class_id) {
      setError("Pick a class for this structure.");
      return;
    }
    if (!structForm.name.trim()) {
      setError("Structure name is required.");
      return;
    }
    if (fees.length === 0) {
      setError("Add at least one fee item.");
      return;
    }
    try {
      const payload = { class_id: structForm.class_id, name: structForm.name.trim(), academic_year: structForm.academic_year || year, fees: fees.map((f) => ({ ...f, amount: Number(f.amount) || 0 })) };
      if (editing) await updateFeeStructure(editing.id, payload);
      else await addFeeStructure(payload);
      setStructOpen(false);
      setSavedAt("Fee structure saved.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onDeleteStructure() {
    if (!confirmDel) return;
    try {
      await deleteFeeStructure(confirmDel);
      setConfirmDel("");
      setSavedAt("Fee structure deleted.");
      load();
    } catch (err) {
      setError((err as Error).message || "Could not delete the fee structure.");
    }
  }

  const setFee = (i: number, patch: Partial<FeeItem>) =>
    setStructForm((f) => ({ ...f, fees: f.fees.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="School profile, fee structure and portal access"
        actions={
          <Tabs<Tab>
            label="Settings sections"
            value={tab}
            onChange={setTab}
            items={[
              { value: "general", label: "General", icon: SettingsIcon },
              { value: "fees", label: "Fee Structure", icon: Wallet },
            ]}
          />
        }
      />

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <Button variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</Button>
        </div>
      )}
      {savedAt && !error && <Toast message={savedAt} onClose={() => setSavedAt("")} />}

      {loading ? (
        <div className="space-y-4" role="status" aria-label="Loading settings">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          {/* ── GENERAL ────────────────────────────────────────── */}
          {tab === "general" && (
            <form onSubmit={onSaveGeneral}>
              <Card className="p-4 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-base font-semibold mb-1">Institution Details</h2>
                  <p className="text-xs text-on-surface/60 mb-4">
                    Basic school information and localization settings.
                  </p>
                  <div className="space-y-4 max-w-2xl">
                    <Field label="School Name *">
                      <Input value={form.school_name} onChange={(e) => setForm((f) => ({ ...f, school_name: e.target.value }))} required />
                    </Field>
                    <div>
                      <p className="text-xs font-medium text-on-surface/70 mb-2">
                        Primary Logo (Desktop) · Recommended: 400×120px
                      </p>
                      <div className="flex items-center gap-3">
                        {settings?.logo_url ? (
                          <img src={settings.logo_url} alt="School logo" className="h-12 rounded-lg border border-border bg-surface-muted object-contain p-1" />
                        ) : (
                          <div className="flex-1 rounded-lg border border-dashed border-border bg-surface-muted/60 py-3 text-center text-xs text-on-surface/40">No logo yet</div>
                        )}
                        {uploading ? (
                          <Button disabled>Uploading…</Button>
                        ) : (
                          <label className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface-muted/60 py-3 cursor-pointer hover:bg-surface-muted text-xs text-on-surface/60">
                            <Upload className="h-4 w-4" aria-hidden="true" />
                            {logoName || "Upload New"}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={onLogoFile}
                            />
                          </label>
                        )}
                        {(logoName || settings?.logo_url) && !uploading && (
                          <Button variant="ghost" onClick={async () => {
                            try {
                              await updateSchoolSettings({ logo_url: "" });
                              setLogoName("");
                              setSettings((s) => (s ? { ...s, logo_url: "" } : s));
                              setSavedAt("Logo removed.");
                            } catch (err) { setError((err as Error).message); }
                          }}>Remove</Button>
                        )}
                      </div>
                    </div>
                    <Field label="School Address">
                      <Input value={form.school_address} onChange={(e) => setForm((f) => ({ ...f, school_address: e.target.value }))} />
                    </Field>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="School Email"><Input type="email" value={form.school_email} onChange={(e) => setForm((f) => ({ ...f, school_email: e.target.value }))} /></Field>
                      <Field label="School Phone"><Input value={form.school_phone} onChange={(e) => setForm((f) => ({ ...f, school_phone: e.target.value }))} /></Field>
                      <Field label="Website"><Input value={form.school_website} onChange={(e) => setForm((f) => ({ ...f, school_website: e.target.value }))} /></Field>
                      <Field label="Motto"><Input value={form.school_motto} onChange={(e) => setForm((f) => ({ ...f, school_motto: e.target.value }))} /></Field>
                      <Field label="Bank Name (shown on invoices)"><Input value={form.bank_name} onChange={(e) => setForm((f) => ({ ...f, bank_name: e.target.value }))} placeholder="Leave blank to omit" /></Field>
                      <Field label="Pass Mark % (report cards)"><Input type="number" min="0" max="100" value={form.pass_mark} onChange={(e) => setForm((f) => ({ ...f, pass_mark: e.target.value }))} /></Field>
                      <Field label="ID Card Validity (months)"><Input type="number" min="1" max="60" value={form.id_card_valid_months} onChange={(e) => setForm((f) => ({ ...f, id_card_valid_months: e.target.value }))} /></Field>
                    </div>
                    <Field label="Admit Card Fee Clearance Date">
                      <Input type="date" value={form.fee_clearance_date} onChange={(e) => setForm((f) => ({ ...f, fee_clearance_date: e.target.value }))} />
                    </Field>
                  </div>
                </div>

                <div>
                  <h2 className="text-base font-semibold mb-4">Localization</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
                    <Field label="Timezone">
                      <Select value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}>
                        {TIMEZONES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="System Currency">
                      <Select value="NPR (रु)" disabled title="Currency is fixed to Nepali rupees (रु) across the portal">
                        <option value="NPR (रु)">NPR (रु)</option>
                      </Select>
                      <p className="mt-1 text-xs text-muted">Fixed to Nepali rupees so every screen shows रु consistently.</p>
                    </Field>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2 border-t border-border">
                  <Button type="button" variant="ghost" onClick={() => load()}>
                    Cancel
                  </Button>
                  <Button type="submit">Save Changes</Button>
                </div>
              </Card>
            </form>
          )}

          {/* ── FEE STRUCTURE ─────────────────────────────────── */}
          {tab === "fees" && (
            <>
            <Card className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-bold tracking-tight text-on-surface">Fee Structure Configuration</h2>
                  <p className="text-xs text-on-surface/60">
                    Manage and assign fee templates across academic grades.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Select className="!w-auto" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                    <option>All Years</option>
                    {yearOptions.map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </Select>
                  <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Create Structure
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 mb-5">
                <Select className="!w-auto" value={year} onChange={(e) => setYear(e.target.value)}>
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>Academic Year: {y}</option>
                  ))}
                </Select>
              </div>

              {visibleStructures.length === 0 && (
                <p className="text-sm text-on-surface/60 py-8 text-center">
                  No fee structures yet. Click &ldquo;Create Structure&rdquo; to add one for a grade.
                </p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-4">
                {visibleStructures.map((s) => {
                  const total = annualTotal(s.fees);
                  return (
                    <div key={s.id} className="card p-4">
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <p className="text-xs text-primary">{className(s.class_id)}</p>
                          <p className="font-semibold text-on-surface">{s.name}</p>
                          <p className="text-[11px] text-on-surface/50">{s.academic_year}</p>
                        </div>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => openEdit(s)} className="grid h-11 w-11 place-items-center rounded-md text-muted transition-colors hover:bg-surface-muted hover:text-primary" aria-label={`Edit ${s.name}`}>
                            <Pencil className="h-5 w-5" aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => setConfirmDel(s.id)} className="grid h-11 w-11 place-items-center rounded-md text-muted transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950 dark:hover:text-rose-200" aria-label={`Delete ${s.name}`}>
                            <Trash2 className="h-5 w-5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {s.fees.map((f, i) => (
                          <div key={i} className="flex items-center justify-between rounded-lg bg-surface-muted/60 border border-border px-3 py-2 text-sm">
                            <span className="flex items-center gap-2 text-on-surface/80">
                              {(() => {
                                const KindIcon = KIND_ICONS[f.kind] ?? ReceiptText;
                                return <KindIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />;
                              })()}
                              <span>
                                {f.name}
                                <span className="text-[11px] text-on-surface/50 ml-2">{f.kind}</span>
                              </span>
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="font-medium text-on-surface">रु{f.amount.toLocaleString("en-IN")}</span>
                              <StatusPill tone="neutral">{f.frequency}</StatusPill>
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
                        <span className="text-xs text-on-surface/50">Estimated Annual Total</span>
                        <span className="font-bold text-on-surface">रु{total.toLocaleString("en-IN")}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-4 sm:p-6">
              <div className="mb-4">
                <h2 className="text-base font-bold tracking-tight text-on-surface">Portal Access</h2>
                <p className="text-xs text-on-surface/60">
                  Link a login (Student/Parent) to one or more children so they can view fee statements on &ldquo;My Fees&rdquo;. Use × on a chip to unlink.
                </p>
              </div>
              {users.length === 0 ? (
                <p className="text-sm text-on-surface/60 py-6 text-center">
                  No portal accounts yet. Provision Student/Parent accounts first, then link each one to a student here.
                </p>
              ) : (
                <div className="space-y-2">
                  {users.map((usr) => {
                    const linkedIds = [...new Set([...(usr.student_ids ?? []), ...(usr.student_id ? [usr.student_id] : [])])];
                    const updateLinks = async (ids: string[]) => {
                      try {
                        await setUserStudents(usr.id, ids);
                        setUsers((list) => list.map((x) => (x.id === usr.id ? { ...x, student_ids: ids, student_id: ids[0] } : x)));
                        setError("");
                      } catch (err) {
                        setError((err as Error).message || "Could not update portal access.");
                      }
                    };
                    return (
                    <div
                      key={usr.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-muted/60 border border-border px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-on-surface truncate">{usr.email}</p>
                        <p className="text-[11px] text-on-surface/50">Role: {usr.role}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {linkedIds.length === 0 && <span className="text-xs text-muted">No student linked</span>}
                          {linkedIds.map((id) => {
                            const st = studentList.find((x) => x.id === id);
                            return (
                              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs">
                                {st ? `${st.name} (${className(st.class_id)})` : id}
                                <button type="button" aria-label={`Unlink ${st?.name ?? id} from ${usr.email}`}
                                  className="grid h-6 w-6 place-items-center rounded-full text-muted hover:text-rose-700"
                                  onClick={() => void updateLinks(linkedIds.filter((x) => x !== id))}>×</button>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <Select
                        className="!w-auto min-w-[220px]"
                        value=""
                        aria-label={`Link a student to ${usr.email}`}
                        onChange={(e) => { if (e.target.value) void updateLinks([...linkedIds, e.target.value]); }}
                      >
                        <option value="">— Link a student —</option>
                        {studentList.filter((st) => !linkedIds.includes(st.id)).map((st) => (
                          <option key={st.id} value={st.id}>{st.name} ({className(st.class_id)})</option>
                        ))}
                      </Select>
                    </div>
                    );
                  })}
                </div>
              )}
            </Card>
            </>
          )}
        </>
      )}

      {/* ── Create / edit structure modal ────────────────────── */}
      <Modal
        open={structOpen}
        onClose={() => setStructOpen(false)}
        title={editing ? "Edit Structure" : "Create Structure"}
        wide
      >
        <form className="space-y-4" onSubmit={onSaveStructure}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Class *">
              <Select value={structForm.class_id} onChange={(e) => setStructForm((f) => ({ ...f, class_id: e.target.value }))}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Academic Year *">
              <Select value={structForm.academic_year} onChange={(e) => setStructForm((f) => ({ ...f, academic_year: e.target.value }))}>
                {yearOptions.map((y) => (<option key={y} value={y}>{y}</option>))}
              </Select>
            </Field>
            <Field label="Structure Name *">
              <Input placeholder="e.g. Standard Academic Curriculum" value={structForm.name} onChange={(e) => setStructForm((f) => ({ ...f, name: e.target.value }))} required />
            </Field>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-on-surface/70">Fee Items</p>
              <button
                type="button"
                onClick={() => setStructForm((f) => ({ ...f, fees: [...f.fees, emptyFeeItem()] }))}
                className="text-xs text-primary flex items-center gap-1 hover:underline"
              >
                <CirclePlus className="h-4 w-4" aria-hidden="true" />
                Add Fee Item
              </button>
            </div>
            <div className="space-y-2">
              {structForm.fees.map((f, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <Select
                    className="col-span-3"
                    value={f.kind}
                    onChange={(e) => setFee(i, { kind: e.target.value })}
                  >
                    {Object.keys(KIND_ICONS).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </Select>
                  <Input
                    className="col-span-4"
                    placeholder="e.g. Tuition Fee"
                    value={f.name}
                    onChange={(e) => setFee(i, { name: e.target.value })}
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    min="0"
                    placeholder="Amount"
                    value={f.amount || ""}
                    onChange={(e) => setFee(i, { amount: Number(e.target.value) })}
                  />
                  <Select
                    className="col-span-2"
                    value={f.frequency}
                    onChange={(e) => setFee(i, { frequency: e.target.value as FeeItem["frequency"] })}
                  >
                    <option>Monthly</option>
                    <option>Quarterly</option>
                    <option>Annual</option>
                  </Select>
                  <button
                    type="button"
                    className="col-span-1 grid min-h-11 place-items-center rounded-md text-muted transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950 dark:hover:text-rose-200"
                    onClick={() => setStructForm((x) => ({ ...x, fees: x.fees.filter((_, j) => j !== i) }))}
                    aria-label="Remove fee item"
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {error && <Alert message={error} type="error" />}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setStructOpen(false)}>Cancel</Button>
            <Button type="submit">{editing ? "Save Changes" : "Create Structure"}</Button>
          </div>
        </form>
      </Modal>

      {/* ── Delete structure ─────────────────────────────────── */}
      <Modal open={!!confirmDel} onClose={() => setConfirmDel("")} title="Delete structure?">
        <p className="text-sm text-on-surface/70 mb-6">
          This permanently removes the fee structure for this grade.
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setConfirmDel("")}>Cancel</Button>
          <Button variant="danger" onClick={onDeleteStructure}>Delete</Button>
        </div>
      </Modal>
    </div>
  );
}