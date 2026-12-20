"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { loadPdfFont, shapePdfText } from "@/lib/pdf-font";
import { getStudent, getUserByEmail, listInvoicesForStudent } from "@/lib/data";
import { useAuthState } from "@/components/dashboard/teacher-scope";
import type { FeeInvoice } from "@/lib/data";
import { Alert, GlassCard, GlassButton, Select, Skeleton } from "@/components/ui";
import { invoiceBalance, invoiceTotals, pdfMoney, safeFilenamePart } from "@/lib/utils";

const CURR = (n: number) => `रु${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

function monthLabel(month: string) {
  const [y, m] = month.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

const STATUS_STYLE: Record<string, string> = {
  PAID: "text-success",
  VOID: "text-on-surface/40 line-through",
  PARTIAL: "text-amber-600",
  PENDING: "text-on-surface/50",
  OVERDUE: "text-rose",
};

export default function MyFeesPage() {
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [children, setChildren] = useState<{ id: string; name: string }[]>([]);
  const [childId, setChildId] = useState("all");
  const [isError, setIsError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { email, ready: authReady } = useAuthState();
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!authReady) return; // wait for auth; never flash "not signed in"
    let cancelled = false;
    (async () => {
      try {
        if (!email) {
          if (!cancelled) setNote("You are not signed in.");
          return;
        }
        const user = await getUserByEmail(email);
        const ids = [...new Set([...(user?.student_ids ?? []), ...(user?.student_id ? [user.student_id] : [])])];
        if (ids.length === 0) {
          if (!cancelled) setNote("No student account is linked to your login yet. Contact the school office.");
          return;
        }
        // Scoped to the linked children only — no download-all.
        const [perChild, students] = await Promise.all([
          Promise.all(ids.map((id) => listInvoicesForStudent(id))),
          Promise.all(ids.map((id) => getStudent(id))),
        ]);
        if (cancelled) return;
        const all = perChild.flat().sort((a, b) => b.month.localeCompare(a.month));
        setInvoices(all);
        setChildren(ids.map((id, i) => ({
          id,
          name: students[i]?.name ?? perChild[i][0]?.student_name ?? "Student",
        })));
      } catch (e) {
        if (!cancelled) { setNote((e as Error).message || "Could not load your fees."); setIsError(true); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [email, authReady, reloadKey]);

  async function downloadReceipt(inv: FeeInvoice) {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    // Devanagari font for Nepali student/fee-item names; helvetica fallback.
    const font = await loadPdfFont(doc);
    const t = (s: string) => shapePdfText(s, font);
    doc.setFont(font, "normal");
    doc.setFontSize(16);
    doc.text("Fee Statement", 14, 18);
    doc.setFontSize(10);
    doc.text(t(`Student: ${inv.student_name}`), 14, 30);
    doc.text(t(`Class: ${inv.class_name}`), 14, 36);
    doc.text(`Period: ${monthLabel(inv.month)}`, 14, 42);
    autoTable(doc, {
      startY: 50,
      head: [["Item", "Amount"]],
      // pdfMoney ("Rs.") kept for consistency even though the embedded
      // font could render रु; helvetica fallback could not.
      body: inv.fee_items.map((f) => [t(f.name), pdfMoney(f.amount)]),
      styles: { font },
      headStyles: { font },
      footStyles: { font },
      foot: [
        ["Total", pdfMoney(inv.total)],
        ["Discount", `-${pdfMoney(inv.discount)}`],
        ["Late fee", pdfMoney(inv.late_fee)],
        ["Payable", pdfMoney(inv.payable)],
        ["Paid", pdfMoney(inv.paid)],
        ["Balance due", pdfMoney(invoiceBalance(inv))],
      ],
    });
    doc.setFont(font, "normal");
    doc.text(`Status: ${inv.status}`, 14, (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10);
    doc.save(`fees-${safeFilenamePart(inv.student_name, "student").toLowerCase()}-${safeFilenamePart(inv.month, "month")}.pdf`);
  }

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">My Fees</h1>
        <p className="text-sm text-on-surface/60">
          {children.length > 0
            ? `Fee statement for ${children.map((c) => c.name).join(", ")}`
            : "Read-only fee statement"}
        </p>
      </header>

      {!loading && !note && invoices.length > 0 && (() => {
        const shown = childId === "all" ? invoices : invoices.filter((i) => i.student_id === childId);
        const t = invoiceTotals(shown);
        return (
          <div className="flex flex-wrap items-center gap-3">
            {children.length > 1 && (
              <Select value={childId} onChange={(e) => setChildId(e.target.value)} aria-label="Choose child" className="!w-auto">
                <option value="all">All children</option>
                {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
            <p className="text-sm text-on-surface/70">
              Payable {CURR(t.payable)} · Paid {CURR(t.paid)} · <span className="font-semibold">Balance {CURR(t.balance)}</span>
              <span className="text-on-surface/50"> (void invoices excluded)</span>
            </p>
          </div>
        );
      })()}

      <GlassCard className="p-4">
        {loading ? (
          <div className="space-y-2" role="status" aria-label="Loading fees"><Skeleton className="h-48 w-full" /></div>
        ) : note ? (
          <div className="space-y-3 py-4">
            {isError ? <Alert message={note} type="error" /> : <p className="text-sm text-on-surface/60 text-center">{note}</p>}
            {isError && <GlassButton variant="ghost" onClick={() => { setLoading(true); setNote(""); setIsError(false); setReloadKey((k) => k + 1); }}>Retry</GlassButton>}
          </div>
        ) : invoices.length === 0 ? (
          <p className="text-sm text-on-surface/60 py-8 text-center">
            No fee invoices yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50 border-b border-on-surface/10">
                  {children.length > 1 && <th className="py-2 pr-2">Student</th>}
                  <th className="py-2 pr-2">Month</th>
                  <th className="py-2 pr-2">Due date</th>
                  <th className="py-2 pr-2 text-right hidden sm:table-cell">Payable</th>
                  <th className="py-2 pr-2 text-right hidden sm:table-cell">Paid</th>
                  <th className="py-2 pr-2 text-right hidden md:table-cell">Balance</th>
                  <th className="py-2 pr-2">Status</th>
                  <th className="py-2 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {(childId === "all" ? invoices : invoices.filter((i) => i.student_id === childId)).map((i) => (
                  <tr key={i.id} className="border-b border-on-surface/5">
                    {children.length > 1 && <td className="py-3 pr-2 text-on-surface/70">{i.student_name}</td>}
                    <td className="py-3 pr-2 font-medium text-on-surface">{monthLabel(i.month)}</td>
                    <td className="py-3 pr-2 text-on-surface/70">{i.due_date}</td>
                    <td className="py-3 pr-2 text-right hidden sm:table-cell">
                      {CURR(i.payable)}
                      {i.late_fee > 0 && <span className="block text-[11px] text-rose">incl. {CURR(i.late_fee)} late fee</span>}
                    </td>
                    <td className="py-3 pr-2 text-right hidden sm:table-cell text-on-surface/70">
                      {i.paid > 0 ? CURR(i.paid) : "—"}
                    </td>
                    <td className="py-3 pr-2 text-right hidden md:table-cell font-medium">{CURR(invoiceBalance(i))}</td>
                    <td className="py-3 pr-2">
                      <span className={STATUS_STYLE[i.status] ?? "text-on-surface/50"}>{i.status}</span>
                    </td>
                    <td className="py-3 text-right">
                      <GlassButton variant="ghost" onClick={() => downloadReceipt(i)}>
                        <Icon name="download" className="h-5 w-5" />
                        PDF
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}