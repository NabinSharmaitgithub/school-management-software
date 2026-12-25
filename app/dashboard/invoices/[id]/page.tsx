"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getInvoiceHydrated, getLateFee, getSchoolSettings } from "@/lib/data";
import { invoiceBalance, pdfMoney, safeFilenamePart } from "@/lib/utils";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { loadPdfFont, shapePdfText } from "@/lib/pdf-font";
import type { FeeInvoice, LateFee, SchoolSettings } from "@/lib/data";
import { GlassButton, Skeleton, StatusPill } from "@/components/ui";

function monthLabel(month: string) {
  const [y, m] = month.split("-");
  if (!m) return month;
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export default function InvoicePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [inv, setInv] = useState<FeeInvoice | null>(null);
  const [school, setSchool] = useState<SchoolSettings | null>(null);
  const [lateFee, setLateFee] = useState<LateFee | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [invoice, s, lf] = await Promise.all([
          getInvoiceHydrated(decodeURIComponent(params.id)),
          getSchoolSettings(),
          getLateFee().catch(() => null),
        ]);
        setLateFee(lf);
        if (cancelled) return;
        setSchool(s);
        if (!invoice) {
          setState("not_found");
          return;
        }
        setInv(invoice);
        setState("ready");
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id, reloadKey]);

  const cur = (n: number) => `रु${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  async function downloadPdf() {
    if (!inv || !school) return;
    const doc = new jsPDF();
    // Devanagari font for Nepali school/student/fee-item names; helvetica fallback.
    const font = await loadPdfFont(doc);
    const t = (s: string) => shapePdfText(s, font);
    doc.setFont(font, "normal");
    doc.setFontSize(16);
    doc.text(t(school.school_name || "School"), 14, 18);
    doc.setFontSize(11);
    doc.text(`Fee Invoice / Receipt #${inv.id}`, 14, 27);
    doc.text(t(`Student: ${inv.student_name}  Class: ${inv.class_name}`), 14, 34);
    doc.text(`Period: ${monthLabel(inv.month)}  Due: ${inv.due_date}  Status: ${inv.status}`, 14, 41);
    autoTable(doc, {
      startY: 48,
      head: [["Fee Item", "Amount"]],
      body: [
        ...inv.fee_items.map((f) => [t(f.name), pdfMoney(f.amount)]),
        ["Sub-total", pdfMoney(inv.total)],
        ...(inv.discount > 0 ? [["Discount", `-${pdfMoney(inv.discount)}`]] : []),
        ...(inv.late_fee > 0 ? [["Late Fee", `+${pdfMoney(inv.late_fee)}`]] : []),
        ["Payable", pdfMoney(inv.payable)],
        ["Paid", pdfMoney(inv.paid)],
        ["Balance Due", pdfMoney(invoiceBalance(inv))],
      ],
      styles: { font },
      headStyles: { font },
    });
    doc.save(`invoice-${safeFilenamePart(inv.student_name, "student").toLowerCase()}-${safeFilenamePart(inv.month, "month")}.pdf`);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between no-print">
        <button onClick={() => router.back()} className="text-sm text-primary hover:underline flex items-center gap-1">
          <Icon name="arrow_back" className="h-5 w-5" />
          Back
        </button>
        <div className="flex gap-2">
          <GlassButton variant="ghost" onClick={downloadPdf} disabled={state !== "ready" || !inv} title={state !== "ready" || !inv ? "Invoice has not loaded yet" : undefined}>
            <Icon name="download" className="h-5 w-5" />
            Download PDF
          </GlassButton>
          <GlassButton onClick={() => window.print()} disabled={state !== "ready" || !inv} title={state !== "ready" || !inv ? "Invoice has not loaded yet" : undefined}>
            <Icon name="print" className="h-5 w-5" />
            Print Receipt
          </GlassButton>
        </div>
      </div>

      {state === "loading" ? (
        <div className="space-y-3" role="status" aria-label="Loading invoice"><Skeleton className="mx-auto h-[560px] w-full max-w-3xl" /></div>
      ) : state === "not_found" ? (
        <div className="glass-panel p-10 text-center text-sm">
          <p className="font-semibold text-on-surface">Invoice not found.</p>
          <p className="mt-1 text-on-surface-v2">
            It may have been deleted, or the link is wrong.
          </p>
        </div>
      ) : state === "error" || !inv || !school ? (
        <div className="glass-panel p-10 text-center text-sm" role="alert">
          <p className="font-semibold text-on-surface">Could not load this invoice.</p>
          <p className="mt-1 text-on-surface-v2">{error}</p>
          <GlassButton variant="ghost" className="mt-4" onClick={() => { setState("loading"); setReloadKey((k) => k + 1); }}>Retry</GlassButton>
        </div>
      ) : (
        <div className="print-doc max-w-3xl mx-auto relative bg-white text-[#1a1a1a] shadow-lg rounded-lg overflow-hidden print:shadow-none">

          <div className="relative px-8 py-10 sm:px-10">
            <div className="absolute top-0 left-0 w-[60px] h-9 bg-[#231f20]" />
            <div className="absolute top-0 right-0 w-36 h-9 bg-[#231f20]" />

            <div className="flex items-center mt-6 pb-6 border-b-2 border-[#d1d1d1]">
              {school.logo_url && (
                <img
                  src={school.logo_url}
                  alt={`${school.school_name} logo`}
                  className="w-[90px] h-[90px] rounded-full shrink-0 mr-6 object-cover border border-black/10"
                />
              )}
              <div>
                <h1 className="text-3xl sm:text-4xl font-black tracking-widest uppercase">{school.school_name}</h1>
                <p className="text-sm font-semibold text-[#333]">{school.school_address}</p>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-6 mt-8 mb-9">
              <div className="max-w-[50%]">
                <p className="text-xs font-extrabold uppercase tracking-wide mb-3">Invoice To :</p>
                <p className="text-xl font-extrabold mb-3">{inv.student_name}</p>
                <p className="text-xs text-[#444] leading-relaxed">
                  Class : {inv.class_name}
                  <br />
                  Academic Year : {inv.academic_year}
                  <br />
                  Period : {monthLabel(inv.month)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-extrabold uppercase tracking-wide mb-3">Total Due</p>
                <div className="flex items-center gap-2 justify-end">
                  <p className="text-2xl sm:text-3xl font-black">{cur(invoiceBalance(inv))}</p>
                  <StatusPill tone={inv.status === "PAID" ? "success" : inv.status === "OVERDUE" ? "error" : inv.status === "PARTIAL" ? "warning" : "neutral"}>{inv.status}</StatusPill>
                </div>
                <p className="text-xs text-[#333] leading-relaxed mt-2">
                  No : #{inv.id}
                  <br />
                  Due Date : {inv.due_date}
                </p>
              </div>
            </div>

            <table className="w-full border-collapse mb-8">
              <thead>
                <tr>
                  <th className="bg-[#231f20] text-white text-left py-3 px-4 text-xs font-extrabold uppercase tracking-wide w-[45%]">Fee Item</th>
                  <th className="bg-[#231f20] text-white text-center py-3 px-4 text-xs font-extrabold uppercase tracking-wide w-[15%]">Qty.</th>
                  <th className="bg-[#231f20] text-white text-center py-3 px-4 text-xs font-extrabold uppercase tracking-wide w-[20%]">Price</th>
                  <th className="bg-[#231f20] text-white text-center py-3 px-4 text-xs font-extrabold uppercase tracking-wide w-[20%]">Total</th>
                </tr>
              </thead>
              <tbody>
                {inv.fee_items.map((f, i) => (
                  <tr key={i}>
                    <td className="border border-[#777] py-3 px-4 text-sm font-bold text-left">{f.name}</td>
                    <td className="border border-[#777] py-3 px-4 text-sm font-bold text-center">1</td>
                    <td className="border border-[#777] py-3 px-4 text-sm font-bold text-center">{cur(f.amount)}</td>
                    <td className="border border-[#777] py-3 px-4 text-sm font-bold text-center">{cur(f.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap justify-between items-start gap-6 mb-16">
              <div className="max-w-[50%]">
                <h3 className="text-sm font-extrabold mb-2">Payment Method :</h3>
                <p className="text-xs text-[#333] leading-relaxed">
                  {school.bank_name ? <>Bank Name : {school.bank_name}<br /></> : null}
                  Pay at the school office or via online transfer.
                  <br />
                  Kindly quote invoice <span className="font-semibold">#{inv.id}</span> when paying.
                  {lateFee && lateFee.penalty_value > 0 && (
                    <><br />Late fee: {lateFee.penalty_type === "PERCENT" ? `${lateFee.penalty_value}%` : cur(lateFee.penalty_value)} after a {lateFee.grace_days}-day grace period past the due date.</>
                  )}
                </p>
              </div>
              <div className="w-full sm:w-[35%]">
                <table className="w-full border-collapse text-xs">
                  <tbody>
                    <tr>
                      <td className="py-1.5 px-2.5 text-right text-[#333]">Sub-total :</td>
                      <td className="py-1.5 px-2.5 text-right font-semibold">{cur(inv.total)}</td>
                    </tr>
                    {inv.discount > 0 && (
                      <tr>
                        <td className="py-1.5 px-2.5 text-right text-[#333]">Discount :</td>
                        <td className="py-1.5 px-2.5 text-right font-semibold">−{cur(inv.discount)}</td>
                      </tr>
                    )}
                    {inv.late_fee > 0 && (
                      <tr>
                        <td className="py-1.5 px-2.5 text-right text-[#333]">Late Fee :</td>
                        <td className="py-1.5 px-2.5 text-right font-semibold">+{cur(inv.late_fee)}</td>
                      </tr>
                    )}
                    <tr className={inv.discount > 0 || inv.late_fee > 0 ? "" : "invisible"}>
                      <td colSpan={2} className="py-0.5" />
                    </tr>
                    <tr className="border-2 border-[#231f20]">
                      <td className="py-2.5 px-2.5 text-sm font-extrabold text-right">Payable :</td>
                      <td className="py-2.5 px-2.5 text-sm font-extrabold text-right">{cur(inv.payable)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-2.5 text-right text-[#333]">Paid :</td>
                      <td className="py-1.5 px-2.5 text-right font-semibold">{cur(inv.paid)}</td>
                    </tr>
                    <tr className="border-t border-[#777]">
                      <td className="py-2 px-2.5 text-sm font-extrabold text-right">Total Due :</td>
                      <td className="py-2 px-2.5 text-sm font-extrabold text-right">{cur(invoiceBalance(inv))}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end">
              <div className="w-[220px] text-center">
                <div className="border-t-2 border-[#231f20] mb-2" />
                <p className="text-xs text-[#333]">Administrator</p>
              </div>
            </div>

            <div className="absolute -bottom-10 -left-10 w-48 h-24 bg-[#3d393d] -z-10" style={{ borderTopLeftRadius: 80, transform: "rotate(-10deg)" }} />
          </div>
        </div>
      )}

      <div className="max-w-3xl mx-auto flex justify-between print:hidden">
        <Link href="/dashboard/finance" className="text-sm text-primary hover:underline flex items-center gap-1">
          <Icon name="payments" className="h-5 w-5" />
          All Invoices
        </Link>
      </div>
    </div>
  );
}