"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  listInvoicesForStudent,
  listPayments,
  getStudent,
  listClasses,
  getSchoolSettings,
} from "@/lib/data";
import type { FeeInvoice, Student, Class, SchoolSettings, Payment } from "@/lib/data";
import { ArrowLeft, Printer } from "lucide-react";
import { Card, Button, Alert, Select, Skeleton } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";

function monthLabel(month: string) {
  const [y, m] = month.split("-");
  if (!m) return month;
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

function cur(n: number) {
  const symbol = "रु";
  return `${symbol}${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export default function FeeSlipPage() {
  const router = useRouter();
  const scope = useTeacherScope();
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!scope.ready) return;
    if (!scope.isAdmin) {
      setError("Fee slips contain fee/payment data and are restricted to administrators.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    // Student id comes from the Documents hub via ?id=
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    (async () => {
      try {
        if (!id) throw new Error("No student selected. Pick a student from the Documents page.");
        const [s, c, invs, pay, set] = await Promise.all([
          getStudent(id),
          listClasses(),
          listInvoicesForStudent(id),
          listPayments(),
          getSchoolSettings(),
        ]);
        if (cancelled) return;
        setStudent(s);
        setClasses(c);
        const studentInvoices = invs;
        setInvoices(studentInvoices);
        const studentPayments = pay.filter((p) => p.student_id === id);
        setPayments(studentPayments);
        setSettings(set);
        if (studentInvoices.length) setSelectedMonth(studentInvoices[0].month);
        setError("");
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, scope.isAdmin, reloadKey]);

  const classOf = classes.find((c) => c.id === student?.class_id);
  const className = classOf ? `${classOf.name} ${classOf.section}` : "";
  const inv = invoices.find((i) => i.month === selectedMonth) || invoices[0];

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading fee slip…">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="mx-auto h-[560px] w-full max-w-3xl" />
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="space-y-3">
        <Alert message={error || "Student not found."} type="error" />
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</Button>
          <Link href="/dashboard/documents"><Button variant="ghost">Back to Documents</Button></Link>
        </div>
      </div>
    );
  }

  if (!inv) {
    return (
      <Card className="p-8 text-center text-sm text-muted">
        No fee invoices found for this student.
      </Card>
    );
  }

  const paymentsForInvoice = payments.filter((p) => p.invoice_id === inv.id);
  // Invoice paid/balance are authoritative; the payment list is detail only.
  const totalPaid = inv.paid;
  const balance = inv.status === "VOID" ? 0 : Math.max(0, inv.payable - inv.paid);

  return (
    <div className="space-y-6">
      <header className="no-print card flex flex-wrap items-center justify-between gap-3 p-4">
        <Link
          href="/dashboard/documents"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Documents
        </Link>
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Fee Slip</h1>
          <p className="text-sm text-muted">
            Fee statement for {student.name} · {monthLabel(inv.month)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {invoices.length > 1 && (
            <Select
              aria-label="Select fee month"
              value={inv.month}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="!w-auto min-w-[160px]"
            >
              {invoices.map((i) => (
                <option key={i.id} value={i.month}>
                  {monthLabel(i.month)}
                </option>
              ))}
            </Select>
          )}
          <Button variant="primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Fee Slip
          </Button>
        </div>
      </header>

      <div className="relative mx-auto max-w-3xl">

        <div className="fee-slip print-doc relative overflow-hidden rounded-lg border-2 border-slate-900 p-8 shadow-lg sm:p-12">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-4">
              {settings?.logo_url && (
                <img
                  src={settings.logo_url}
                  alt={`${settings?.school_name} logo`}
                  className="w-[80px] h-[80px] rounded-full object-cover border border-slate-200"
                />
              )}
              <div>
                <h1 className="text-2xl font-black text-slate-900 uppercase tracking-wider">
                  {settings?.school_name}
                </h1>
                <p className="text-xs text-slate-500">{settings?.school_address}</p>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Fee Slip
                </div>
                <div className="text-xs text-slate-500">
                  No: {inv.id} · {monthLabel(inv.month)}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
            <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
              <p className="text-xs font-bold text-slate-500 uppercase">Student Information</p>
              <div className="space-y-2 mt-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Name:</span>
                  <span className="font-medium">{student.name}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Roll No:</span>
                  <span className="font-medium">{student.roll_number}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Admission No:</span>
                  <span className="font-medium">{student.admission_number || "—"}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Class:</span>
                  <span className="font-medium">{className}</span>
                </div>
              </div>
            </div>
            <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
              <p className="text-xs font-bold text-slate-500 uppercase">Fee Summary</p>
              <div className="space-y-2 mt-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Period:</span>
                  <span className="font-medium">{monthLabel(inv.month)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Total Payable:</span>
                  <span className="font-medium">{cur(inv.payable)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Paid:</span>
                  <span className="font-medium text-emerald-600">{cur(totalPaid)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Balance Due:</span>
                  <span className="font-medium text-rose-600">{cur(Math.max(0, balance))}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Status:</span>
                  <span className={`font-medium ${inv.status === "PAID" ? "text-emerald-600" : inv.status === "OVERDUE" ? "text-rose-600" : "text-amber-600"}`}>
                    {inv.status}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mb-6">
            <h3 className="text-xs font-bold text-slate-500 uppercase mb-2">Fee Items</h3>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-600">
                  <th className="py-3 px-4 text-left text-xs font-bold">Item</th>
                  <th className="py-3 px-4 text-left text-xs font-bold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.fee_items.map((f, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-3 px-4">{f.name}</td>
                    <td className="py-3 px-4 text-right">{cur(f.amount)}</td>
                  </tr>
                ))}
                {inv.discount > 0 && (
                  <tr className="border-b border-slate-100">
                    <td className="py-3 px-4">Discount</td>
                    <td className="py-3 px-4 text-right text-emerald-600">−{cur(inv.discount)}</td>
                  </tr>
                )}
                {inv.late_fee > 0 && (
                  <tr className="border-b border-slate-100">
                    <td className="py-3 px-4">Late Fee</td>
                    <td className="py-3 px-4 text-right text-rose-600">+{cur(inv.late_fee)}</td>
                  </tr>
                )}
                <tr className="bg-slate-50 font-bold border-t border-slate-200">
                  <td className="py-3 px-4 text-right">Total Payable</td>
                  <td className="py-3 px-4 text-right">{cur(inv.payable)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {paymentsForInvoice.length > 0 && (
            <div className="mb-6">
              <h3 className="text-xs font-bold text-slate-500 uppercase mb-2">Payment History</h3>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-600">
                    <th className="py-3 px-4 text-left text-xs font-bold">Date</th>
                    <th className="py-3 px-4 text-left text-xs font-bold">Amount</th>
                    <th className="py-3 px-4 text-left text-xs font-bold">Method</th>
                    <th className="py-3 px-4 text-left text-xs font-bold">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentsForInvoice.map((p) => (
                    <tr key={p.id} className="border-b border-slate-100">
                      <td className="py-3 px-4">{p.date}</td>
                      <td className="py-3 px-4">{cur(p.amount)}</td>
                      <td className="py-3 px-4">{p.method}</td>
                      <td className="py-3 px-4 text-xs text-slate-400">{p.receipt_number || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-8 pt-6 border-t border-slate-200 flex justify-between items-center">
            <div>
              <p className="text-xs text-slate-500">Authorized Signatory</p>
              <div className="h-1 w-24 border-t border-slate-900 mt-2"></div>
              <p className="text-xs text-slate-500 mt-1">Accounts Office</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Received By</p>
              <div className="h-1 w-24 border-t border-slate-900 mt-2"></div>
              <p className="text-xs text-slate-500 mt-1">Parent / Guardian Signature</p>
            </div>
          </div>

          <div className="absolute top-4 right-4 text-[10px] font-bold text-slate-300 uppercase tracking-widest rotate-[-15deg]">
            OFFICIAL DOCUMENT
          </div>
        </div>

        <div className="no-print mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </Button>
          <Button variant="primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Fee Slip
          </Button>
        </div>
      </div>
    </div>
  );
}
