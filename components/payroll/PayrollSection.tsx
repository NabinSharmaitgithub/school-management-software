"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import { listStaff, getPayslips, generatePayroll, updatePayslipStatus, updatePayslipAmounts, getSchoolSettings, updateStaff, FALLBACK_BASIC_SALARY } from "@/lib/data";
import { monthLabel, monthOptions } from "@/lib/utils";
import type { Staff, Payslip, SchoolSettings } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Field, GlassButton, GlassCard, Input, Modal, Select, StatusPill, Alert, Skeleton } from "@/components/ui";

function net(p: Payslip) {
  return p.basic + p.allowances - p.deductions;
}

// Integer month arithmetic: on Jan 31 this still yields Feb, not March.
const MONTHS = monthOptions(6);

export default function PayrollSection() {
  const scope = useTeacherScope();
  const isAdmin = scope.isAdmin;
  const [staff, setStaff] = useState<Staff[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const CURR = (n: number) => `रु${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  const [month, setMonth] = useState(MONTHS[0]);
  const [dept, setDept] = useState("All");
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState<Payslip | null>(null);
  const [toast, setToast] = useState("");
  const [editing, setEditing] = useState<Payslip | null>(null);
  const [salaryDrafts, setSalaryDrafts] = useState<Record<string, { basic: string; allowances: string; deductions: string }>>({});
  const [savingSalary, setSavingSalary] = useState<string>("");
  const [basic, setBasic] = useState("");
  const [allowances, setAllowances] = useState("");
  const [deductions, setDeductions] = useState("");

  const load = async () => {
    try {
      const [st, ps, set] = await Promise.all([listStaff(), getPayslips(), getSchoolSettings()]);
      setStaff(st);
      setPayslips(ps);
      setSettings(set);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Never fetch payroll data before the admin gate resolves: a teacher
    // reaching this component must not trigger (denied) payslip reads.
    if (scope.ready && isAdmin) load();
    else if (scope.ready) setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, isAdmin]);

  const depts = useMemo(() => Array.from(new Set(staff.map((s) => s.department || "General"))).sort(), [staff]);

  const rows = useMemo(
    () =>
      payslips
        .filter((p) => p.month === month && (dept === "All" || p.department === dept))
        .sort((a, b) => a.staff_name.localeCompare(b.staff_name)),
    [payslips, month, dept]
  );

  const totalBasic = rows.reduce((s, r) => s + r.basic, 0);
  const totalDed = rows.reduce((s, r) => s + r.deductions, 0);
  const totalNet = rows.reduce((s, r) => s + net(r), 0);
  const paidCount = rows.filter((r) => r.status === "paid").length;

  const activeStaff = staff.filter((s) => s.status !== "inactive");
  const covered = useMemo(
    () => new Set(payslips.filter((p) => p.month === month).map((p) => p.staff_id)),
    [payslips, month]
  );
  const uncovered = activeStaff.filter((s) => !covered.has(s.id));

  async function onRunPayroll(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (uncovered.length === 0) {
      setToast("All active staff already have payslips for this month.");
      return;
    }
    setRunning(true);
    try {
      const created = await generatePayroll(month);
      setToast(`Payroll generated for ${created} staff member${created === 1 ? "" : "s"}.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  async function setStatus(ps: Payslip, status: "paid" | "pending") {
    setToast("");
    try {
      await updatePayslipStatus(ps.id, status);
      setPayslips((prev) => prev.map((p) => (p.id === ps.id ? { ...p, status } : p)));
      if (preview?.id === ps.id) setPreview((pr) => (pr ? { ...pr, status } : pr));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function openEdit(ps: Payslip) {
    setBasic(String(ps.basic));
    setAllowances(String(ps.allowances));
    setDeductions(String(ps.deductions));
    setEditing(ps);
  }

  async function saveAmounts(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!isAdmin) {
      setError("Only administrators can edit payslip amounts.");
      return;
    }
    const b = Number(basic), a = Number(allowances), d = Number(deductions);
    if (!isFinite(b) || b < 0 || !isFinite(a) || a < 0 || !isFinite(d) || d < 0) {
      setError("Amounts must be non-negative numbers.");
      return;
    }
    try {
      await updatePayslipAmounts(editing.id, b, a, d);
      const updated = { ...editing, basic: b, allowances: a, deductions: d };
      setPayslips((prev) => prev.map((p) => (p.id === editing.id ? updated : p)));
      if (preview?.id === editing.id) setPreview(updated);
      setEditing(null);
      setToast("Payslip amounts updated.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const missingSalary = activeStaff.filter(
    (st) => !(Number.isFinite(st.basic_salary) && (st.basic_salary ?? 0) > 0)
  );

  async function saveSalary(st: Staff) {
    const draft = salaryDrafts[st.id] ?? { basic: "", allowances: "", deductions: "" };
    const basic = draft.basic.trim() ? Number(draft.basic) : st.basic_salary;
    const allow = draft.allowances.trim() ? Number(draft.allowances) : (st.allowances ?? 0);
    const ded = draft.deductions.trim() ? Number(draft.deductions) : (st.deductions ?? 0);
    if (!Number.isFinite(basic) || (basic ?? 0) <= 0) {
      setError(`Enter a positive basic salary for ${st.name}.`);
      return;
    }
    if (!Number.isFinite(allow) || allow < 0 || !Number.isFinite(ded) || ded < 0) {
      setError("Allowances and deductions must be zero or more (blank = 0, never invented).");
      return;
    }
    setSavingSalary(st.id);
    setError("");
    try {
      await updateStaff(st.id, { basic_salary: basic, allowances: allow, deductions: ded });
      setStaff((prev) => prev.map((x) => (x.id === st.id ? { ...x, basic_salary: basic, allowances: allow, deductions: ded } : x)));
      setToast(`Salary saved for ${st.name}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingSalary("");
    }
  }

  if (!scope.ready) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading payroll"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
    );
  }

  if (!isAdmin) {
    return (
      <GlassCard className="p-8 text-center text-sm text-slate-500">
        Payroll and salary information is restricted to administrators.
      </GlassCard>
    );
  }
  return (
    <>
      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}
      {toast && <p className="text-xs text-success bg-emerald/10 border border-emerald/20 rounded-lg px-3 py-2">{toast}</p>}
      {missingSalary.length > 0 && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {missingSalary.length} active staff have no basic salary set
          ({missingSalary.map((st) => st.name).join(", ")}). Generating payroll will
          use the fallback {CURR(FALLBACK_BASIC_SALARY)} for them and flag those
          payslips — set real salaries below first.
        </p>
      )}

      <GlassCard className="p-4 sm:p-6">
        <h3 className="text-sm font-semibold mb-1">Staff salary fields</h3>
        <p className="text-xs text-on-surface/60 mb-3">
          Basic, allowances and deductions used when generating payroll.
          Unset allowances/deductions are रु0 — never invented.
        </p>
        <div className="space-y-2">
          {activeStaff.map((st) => (
            <div key={st.id} className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-on-surface min-w-40">
                {st.name}
                <span className="block text-xs text-on-surface/50">
                  {st.department} · {st.basic_salary ? `Basic ${CURR(st.basic_salary)}` : "No salary set"} · Allowances {st.allowances != null ? CURR(st.allowances) : "unset (रु0)"} · Deductions {st.deductions != null ? CURR(st.deductions) : "unset (रु0)"}
                </span>
              </span>
              {(["basic", "allowances", "deductions"] as const).map((field) => (
                <label key={field} className="text-xs text-on-surface/60">
                  {field === "basic" ? "Basic" : field === "allowances" ? "Allowances" : "Deductions"}
                  <Input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    className="!w-32"
                    aria-label={`${field} for ${st.name}`}
                    placeholder={String(field === "basic" ? st.basic_salary ?? "" : field === "allowances" ? st.allowances ?? 0 : st.deductions ?? 0)}
                    value={salaryDrafts[st.id]?.[field] ?? ""}
                    onChange={(e) => setSalaryDrafts((d) => ({ ...d, [st.id]: { basic: d[st.id]?.basic ?? "", allowances: d[st.id]?.allowances ?? "", deductions: d[st.id]?.deductions ?? "", [field]: e.target.value } }))}
                  />
                </label>
              ))}
              <GlassButton
                variant="ghost"
                disabled={savingSalary === st.id || !Object.values(salaryDrafts[st.id] ?? {}).some((v) => v.trim())}
                title={savingSalary === st.id ? "Saving…" : !Object.values(salaryDrafts[st.id] ?? {}).some((v) => v.trim()) ? "Enter a value first" : undefined}
                onClick={() => saveSalary(st)}
              >
                {savingSalary === st.id ? "Saving…" : "Save salary"}
              </GlassButton>
            </div>
          ))}
          {activeStaff.length === 0 && (
            <p className="text-sm text-on-surface/60">No active staff.</p>
          )}
        </div>
      </GlassCard>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard className="p-4">
          <p className="text-[11px] uppercase text-on-surface/50 font-semibold">Payroll Month</p>
          <p className="text-lg font-bold text-on-surface">{monthLabel(month)}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[11px] uppercase text-on-surface/50 font-semibold">Roster Size</p>
          <p className="text-lg font-bold text-on-surface">{rows.length} <span className="text-sm font-normal text-on-surface/50">({paidCount} paid)</span></p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[11px] uppercase text-on-surface/50 font-semibold">Gross (Basic + Allowances)</p>
          <p className="text-lg font-bold text-on-surface">{CURR(totalBasic + rows.reduce((s, r) => s + r.allowances, 0))}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[11px] uppercase text-on-surface/50 font-semibold">Net Payable</p>
          <p className="text-lg font-bold text-on-surface text-emerald-600">{CURR(totalNet)}</p>
        </GlassCard>
      </div>

      <GlassCard className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Field label="Month">
            <Select className="!w-auto" value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTHS.map((m) => (
                <option key={m} value={m}>{monthLabel(m)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Department">
            <Select className="!w-auto" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option>All</option>
              {depts.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>
          <GlassButton
            onClick={() => onRunPayroll({ preventDefault: () => {} } as React.FormEvent)}
            disabled={running || uncovered.length === 0}
            title={running ? "Generating…" : uncovered.length === 0 ? "Every active/on-leave staff member already has a payslip this month" : undefined}
          >
            <Icon name="bolt" className="h-5 w-5" />
            {running ? "Generating…" : `Generate ${uncovered.length} payslip${uncovered.length === 1 ? "" : "s"}`}
          </GlassButton>
          <div className="ml-auto text-xs text-on-surface/50">
            {uncovered.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-amber">
                <Icon name="info" className="h-4 w-4" />
                {uncovered.length} active staff not yet in this payroll
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-success">
                <Icon name="check_circle" className="h-4 w-4" />
                All active staff covered
              </span>
            )}
          </div>
        </div>

        {loading ? (
          <div className="space-y-3" role="status" aria-label="Loading payslips"><Skeleton className="h-10 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-on-surface/60">
            <p>No payslips for {monthLabel(month)}{dept !== "All" ? ` in ${dept}` : ""}. Use Generate above{uncovered.length ? ` (${uncovered.length} staff uncovered)` : ""}.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="text-left text-xs text-on-surface/50 border-b border-on-surface/10">
                  <th className="py-2 pr-2">Staff</th>
                  <th className="py-2 pr-2">Department</th>
                  <th className="py-2 pr-2 text-right">Basic</th>
                  <th className="py-2 pr-2 text-right">Allowances</th>
                  <th className="py-2 pr-2 text-right">Deductions</th>
                  <th className="py-2 pr-2 text-right">Net</th>
                  <th className="py-2 pr-2">Status</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-on-surface/5">
                    <td className="py-3 pr-2">
                      <p className="font-medium text-on-surface">{r.staff_name}</p>
                      <p className="text-xs text-on-surface/50">
                        {r.staff_id}
                        {r.salary_fallback && <span className="text-amber-600"> · fallback salary</span>}
                      </p>
                    </td>
                    <td className="py-3 pr-2 text-on-surface/70">{r.department}</td>
                    <td className="py-3 pr-2 text-right">{CURR(r.basic)}</td>
                    <td className="py-3 pr-2 text-right text-emerald-600">+{CURR(r.allowances)}</td>
                    <td className="py-3 pr-2 text-right text-error">−{CURR(r.deductions)}</td>
                    <td className="py-3 pr-2 text-right font-semibold text-on-surface">{CURR(net(r))}</td>
                    <td className="py-3 pr-2">
                      <StatusPill tone={r.status === "paid" ? "success" : "neutral"}>{r.status}</StatusPill>
                    </td>
                    <td className="py-3 text-right">
                      <GlassButton variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setPreview(r)}>
                        Payslip
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold text-on-surface">
                  <td className="py-2 pr-2 pt-3" colSpan={2}>Totals</td>
                  <td className="py-2 pr-2 pt-3 text-right">{CURR(totalBasic)}</td>
                  <td className="py-2 pr-2 pt-3 text-right">{CURR(rows.reduce((s, r) => s + r.allowances, 0))}</td>
                  <td className="py-2 pr-2 pt-3 text-right">{CURR(totalDed)}</td>
                  <td className="py-2 pr-2 pt-3 text-right">{CURR(totalNet)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={`Payslip · ${preview ? monthLabel(preview.month) : ""}`}>
        {preview && (
          <div>
            <div className="rounded-xl border border-slate-200 bg-surface p-4">
              <div className="flex items-center justify-between border-b border-on-surface/10 pb-3 mb-3">
                <div>
                  <p className="font-bold text-primary">{settings?.school_name || "School"}</p>
                  <p className="text-xs text-on-surface/50">Salary Statement · {monthLabel(preview.month)}</p>
                </div>
                <StatusPill tone={preview.status === "paid" ? "success" : "neutral"}>{preview.status}</StatusPill>
              </div>

              <div className="grid grid-cols-2 gap-y-1 text-sm mb-4">
                <p className="text-xs text-on-surface/50">Employee</p>
                <p className="font-medium text-right">{preview.staff_name}</p>
                <p className="text-xs text-on-surface/50">Staff ID</p>
                <p className="text-right text-on-surface/80">{preview.staff_id}</p>
                <p className="text-xs text-on-surface/50">Department</p>
                <p className="text-right text-on-surface/80">{preview.department}</p>
                {preview.payment_date && (
                  <>
                    <p className="text-xs text-on-surface/50">Paid On</p>
                    <p className="text-right text-on-surface/80">{preview.payment_date}</p>
                  </>
                )}
              </div>

              <table className="w-full text-sm">
                <tbody>
                  <tr className="border-b border-on-surface/10">
                    <td className="py-2 text-on-surface/70">Basic Salary</td>
                    <td className="py-2 text-right font-medium">{CURR(preview.basic)}</td>
                  </tr>
                  <tr className="border-b border-on-surface/10">
                    <td className="py-2 text-on-surface/70">Allowances</td>
                    <td className="py-2 text-right font-medium text-emerald-600">+{CURR(preview.allowances)}</td>
                  </tr>
                  <tr className="border-b border-on-surface/10">
                    <td className="py-2 text-on-surface/70">Deductions</td>
                    <td className="py-2 text-right font-medium text-error">−{CURR(preview.deductions)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 font-semibold text-on-surface">Net Payable</td>
                    <td className="py-3 text-right font-bold text-on-surface">{CURR(net(preview))}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex justify-between items-center mt-4">
              <div className="flex gap-2">
                <GlassButton variant="ghost" onClick={() => openEdit(preview)}>
                  <Icon name="edit" className="h-5 w-5" />
                  Edit Amounts
                </GlassButton>
                {preview.status === "pending" ? (
                  <GlassButton onClick={() => setStatus(preview, "paid")}>
                    <Icon name="check" className="h-5 w-5" />
                    Mark as Paid
                  </GlassButton>
                ) : (
                  <GlassButton variant="ghost" onClick={() => setStatus(preview, "pending")}>
                    Revert to Pending
                  </GlassButton>
                )}
              </div>
              <div className="flex gap-2">
                <GlassButton variant="ghost" onClick={() => window.print()}>
                  <Icon name="print" className="h-5 w-5" />
                  Print
                </GlassButton>
                <GlassButton variant="ghost" onClick={() => setPreview(null)}>
                  Close
                </GlassButton>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {preview && (
        <div className="print-doc payslip-print hidden print:block max-w-2xl mx-auto bg-white text-black p-8">
          <h2 className="text-xl font-bold">{settings?.school_name || "School"}</h2>
          <p className="text-sm">Salary Statement · {monthLabel(preview.month)}</p>
          <table className="w-full text-sm mt-6">
            <tbody>
              <tr><td className="py-2">Employee</td><td className="py-2 text-right font-medium">{preview.staff_name}</td></tr>
              <tr><td className="py-2">Department</td><td className="py-2 text-right">{preview.department}</td></tr>
              <tr><td className="py-2">Basic Salary</td><td className="py-2 text-right">{CURR(preview.basic)}</td></tr>
              <tr><td className="py-2">Allowances</td><td className="py-2 text-right">+{CURR(preview.allowances)}</td></tr>
              <tr><td className="py-2">Deductions</td><td className="py-2 text-right">−{CURR(preview.deductions)}</td></tr>
              <tr className="border-t-2 border-black font-bold"><td className="py-3">Net Payable</td><td className="py-3 text-right">{CURR(net(preview))}</td></tr>
              <tr><td className="py-2">Status</td><td className="py-2 text-right">{preview.status}{preview.payment_date ? ` · ${preview.payment_date}` : ""}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit Amounts · ${editing ? editing.staff_name : ""}`}>
        {editing && (
          <form onSubmit={saveAmounts} className="space-y-4">
            <Field label="Basic Salary">
              <Input type="number" inputMode="numeric" value={basic} onChange={(e) => setBasic(e.target.value)} required />
            </Field>
            <Field label="Allowances">
              <Input type="number" inputMode="numeric" value={allowances} onChange={(e) => setAllowances(e.target.value)} required />
            </Field>
            <Field label="Deductions">
              <Input type="number" inputMode="numeric" value={deductions} onChange={(e) => setDeductions(e.target.value)} required />
            </Field>
            <div className="flex justify-between items-center pt-1">
              <p className="text-sm text-on-surface/70">Net Payable: <span className="font-semibold text-on-surface">{CURR(Number(basic) + Number(allowances) - Number(deductions))}</span></p>
              <GlassButton type="submit">
                <Icon name="save" className="h-5 w-5" />
                Save
              </GlassButton>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
