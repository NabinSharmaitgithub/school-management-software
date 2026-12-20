"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { loadPdfFont, shapePdfText } from "@/lib/pdf-font";
import {
  listClasses,
  listSubjects,
  listExams,
  addExam,
  listExamSessions,
  addExamSession,
  updateExamSession,
  deleteExamSession,
  addExamSessionsBulk,
  updateExam,
  deleteExam,
  getSchoolSettings,
} from "@/lib/data";
import type { Exam, ExamSession, Subject, Class } from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Input, Modal, Select, Skeleton, StatusPill } from "@/components/ui";
import { currentAcademicYear, normalizeAcademicYear, safeFilenamePart, todayLocal } from "@/lib/utils";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type BulkRow = { subject_id: string; date: string; start: string; end: string; room: string; invigilator: string };

function emptyBulkRow(): BulkRow {
  return {
    subject_id: "",
    date: todayLocal(),
    start: "09:00",
    end: "12:00",
    room: "",
    invigilator: "",
  };
}

function dayName(date: string) {
  return WEEKDAYS[new Date(date + "T00:00:00").getDay()];
}

function fmtDate(date: string) {
  const parts = date.split("-");
  if (parts.length !== 3) return date;
  const d = new Date(date + "T00:00:00");
  return `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "short" })}`;
}

function fmtDateFull(date: string) {
  const parts = date.split("-");
  if (parts.length !== 3) return date;
  const d = new Date(date + "T00:00:00");
  return `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "long" })} ${d.getFullYear()}`;
}

export default function ExamSchedulesPage() {
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [examId, setExamId] = useState("");
  const [gradeFilter, setGradeFilter] = useState("All");

  const [createOpen, setCreateOpen] = useState(false);
  const [newExamName, setNewExamName] = useState("");
  const [academicYear, setAcademicYear] = useState(currentAcademicYear());

  const [slotOpen, setSlotOpen] = useState(false);
  const [slot, setSlot] = useState({
    id: "",
    subject_id: "",
    date: todayLocal(),
    start: "09:00",
    end: "12:00",
    class_ids: [] as string[],
    room: "",
    invigilator: "",
  });
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [confirmDeleteExam, setConfirmDeleteExam] = useState(false);
  const [confirmDel, setConfirmDel] = useState("");
  const [saving, setSaving] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([emptyBulkRow()]);
  const [bulkClasses, setBulkClasses] = useState<string[]>([]);

  const load = async () => {
    try {
      const [c, s, e, se] = await Promise.all([
        listClasses(),
        listSubjects(),
        listExams(),
        listExamSessions(),
      ]);
      setClasses(c);
      setSubjects(s);
      setExams(e);
      setSessions(se);
      if (e.length) setExamId((prev) => (prev && e.some((x) => x.id === prev) ? prev : e[0].id));
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const subjName = (id: string) => subjects.find((s) => s.id === id)?.name ?? id;
  const className = (id: string) => {
    const c = classes.find((x) => x.id === id);
    return c ? `${c.name.replace("Grade ", "")} ${c.section}` : id;
  };

  const visible = useMemo(() => {
    if (gradeFilter === "All") return sessions.filter((s) => s.exam_id === examId);
    const schoolGrade = parseInt(gradeFilter, 10);
    return sessions.filter((s) => {
      if (s.exam_id !== examId) return false;
      return s.class_ids.some((cid) => {
        const c = classes.find((x) => x.id === cid);
        return c ? parseInt(c.name.replace(/\D/g, ""), 10) === schoolGrade : false;
      });
    });
  }, [sessions, examId, gradeFilter, classes]);

  const sorted = [...visible].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

  async function onCreateExam(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!newExamName.trim()) {
      setError("Exam name is required.");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      if (editingExam) {
        await updateExam(editingExam.id, {
          name: newExamName.trim(),
          academic_year: normalizeAcademicYear(academicYear) ?? academicYear,
        });
        setEditingExam(null);
      } else {
        await addExam({
          name: newExamName.trim(),
          academic_year: normalizeAcademicYear(academicYear) ?? academicYear,
        });
      }
      setCreateOpen(false);
      setNewExamName("");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onAddSlot(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (saving) return;
    if (!slot.subject_id || slot.class_ids.length === 0) {
      setError("Subject and class(es) are required.");
      return;
    }
    if (!slot.date || slot.end <= slot.start) {
      setError("Pick a date and an end time after the start time.");
      return;
    }
    const session = {
      exam_id: examId,
      subject_id: slot.subject_id,
      class_ids: slot.class_ids,
      date: slot.date,
      start: slot.start,
      end: slot.end,
      room: slot.room.trim() || undefined,
      invigilator: slot.invigilator.trim() || undefined,
    };
    setSaving(true);
    try {
      // Editing updates the existing session; only a blank id creates one.
      if (slot.id) await updateExamSession(slot.id, session);
      else await addExamSession(session);
      setSlotOpen(false);
      setSlot((s) => ({ ...s, id: "", class_ids: [] }));
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function openEdit(s: ExamSession) {
    setSlot({
      id: s.id,
      subject_id: s.subject_id,
      date: s.date,
      start: s.start,
      end: s.end,
      class_ids: [...s.class_ids],
      room: s.room ?? "",
      invigilator: s.invigilator ?? "",
    });
    setError("");
    setSlotOpen(true);
  }

  function toggleClass(id: string) {
    setSlot((s) => ({
      ...s,
      class_ids: s.class_ids.includes(id) ? s.class_ids.filter((x) => x !== id) : [...s.class_ids, id],
    }));
  }

  function toggleBulkClass(id: string) {
    setBulkClasses((cs) => (cs.includes(id) ? cs.filter((x) => x !== id) : [...cs, id]));
  }

  function updateBulkRow(i: number, patch: Partial<BulkRow>) {
    setBulkRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  async function onAddBulk(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (saving) return;
    if (bulkClasses.length === 0 || bulkRows.some((r) => !r.subject_id)) {
      setError("Pick class(es) and a subject for every row.");
      return;
    }
    if (bulkRows.some((r) => !r.date || r.end <= r.start)) {
      setError("Every row needs a date and an end time after its start time.");
      return;
    }
    setSaving(true);
    try {
      await addExamSessionsBulk(
        bulkRows.map((r) => ({
          exam_id: examId,
          subject_id: r.subject_id,
          class_ids: bulkClasses,
          date: r.date,
          start: r.start,
          end: r.end,
          room: r.room.trim() || undefined,
          invigilator: r.invigilator.trim() || undefined,
        }))
      );
      setBulkOpen(false);
      setBulkRows([emptyBulkRow()]);
      setBulkClasses([]);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onDownloadPDF() {
    const exam = exams.find((x) => x.id === examId);
    if (!exam || sorted.length === 0) return;
    const settings = await getSchoolSettings();
    const dates = sorted.map((s) => s.date).sort();
    const startDate = dates[0];
    const endDate = dates[dates.length - 1];
    const classNames = Array.from(new Set(sorted.flatMap((s) => s.class_ids))).map(className);
    const timings = Array.from(new Set(sorted.map((s) => `${s.start} – ${s.end}`)));
    const venues = Array.from(new Set(sorted.map((s) => s.room).filter((r): r is string => !!r)));

    const doc = new jsPDF({ unit: "mm", format: "a4" });
    // Devanagari font (school/subject/invigilator names may be Nepali);
    // falls back to helvetica if the font cannot load. t() shapes ि.
    const font = await loadPdfFont(doc);
    const t = (s: string) => shapePdfText(s, font);
    const M = 14;
    const W = 210;
    const primary = settings.primary_color || "#0F766E";
    let y = 18;

    // Header: logo (image if set, else school initial in a colored circle) + name, horizontally
    let nameX = M + (settings.logo_url ? 34 : 0);
    if (settings.logo_url) {
      const logoY = y - 14;
      const logoH = 12;
      try {
        const res = await fetch(settings.logo_url);
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result as string);
          r.onerror = () => reject(new Error("read"));
          r.readAsDataURL(blob);
        });
        const props = await doc.getImageProperties(dataUrl);
        const logoW = (props.width / props.height) * logoH;
        doc.addImage(dataUrl, blob.type === "image/png" ? "PNG" : "JPEG", M, logoY, logoW, logoH);
        y = Math.max(y, logoY + 12);
      } catch {
        settings.logo_url = "";
        nameX = M; // logo failed: don't leave a 34mm gap before the name
      }
    }
    // No logo set: print no logo rather than an invented initial badge.
    doc.setTextColor(30, 30, 30);
    doc.setFont(font, "normal");
    doc.setFontSize(18);
    doc.text(t(settings.school_name), nameX, y);

    // Divider only below the body area, clear of the logo/name row
    doc.setDrawColor(primary);
    doc.setLineWidth(0.6);
    doc.line(M, y, W - M, y);
    y += 8;

    // Notice text (auto-filled from exam data)
    const yr = exam.academic_year.replace(/\s+/g, " ");
    const notice =
      `This is to notify all students, parents, and faculty members that the ${exam.name} Examination ` +
      `for the academic session ${yr} is scheduled to commence on ${fmtDateFull(startDate)} and conclude on ${fmtDateFull(endDate)}.`;
    doc.setFont(font, "normal");
    doc.setFontSize(11);
    const noticeLines = doc.splitTextToSize(t(notice), W - M * 2) as string[];
    doc.text(noticeLines, M, y);
    y += doc.getTextDimensions(noticeLines.join("\n")).h + 8;

    // Key Examination Details
    doc.setFont(font, "bold");
    doc.setFontSize(12);
    doc.text("Key Examination Details", M, y);
    y += 7;
    doc.setFont(font, "normal");
    doc.setFontSize(10.5);
    const details: [string, string][] = [
      ["Classes / Grades:", classNames.join(", ") || "—"],
      ["Exam Timings:", timings.join(", ") || "—"],
      ["Venue:", venues.join(", ") || "—"],
    ];
    for (const [k, v] of details) {
      doc.setFont(font, "bold");
      const labelW = doc.getTextDimensions(k).w + 3;
      doc.text(k, M, y);
      doc.setFont(font, "normal");
      const valueLines = doc.splitTextToSize(t(v), W - M * 2 - labelW) as string[];
      doc.text(valueLines, M + labelW, y);
      // Advance by the WRAPPED height, not one line, or long class lists
      // overlap the next detail row.
      y += Math.max(5, valueLines.length * 5 + 1);
    }
    y += 6;

    // Exam Routine Table
    doc.setFont(font, "bold");
    doc.setFontSize(12);
    doc.text("Exam Routine", M, y);
    y += 4;

    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [["Date", "Day", "Subject", "Time", "Room / Venue", "Invigilator"]],
      body: sorted.map((s) => [
        fmtDate(s.date),
        dayName(s.date),
        t(subjName(s.subject_id)),
        `${s.start} – ${s.end}`,
        t(s.room || "—"),
        t(s.invigilator || "—"),
      ]),
      theme: "grid",
      headStyles: { fillColor: primary, fontSize: 10, fontStyle: "bold", font },
      styles: { fontSize: 10, cellPadding: 2.5, font },
      columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 20 }, 2: { cellWidth: 52 }, 3: { cellWidth: 28 }, 4: { cellWidth: 28 }, 5: { cellWidth: 30 } },
    });

    // Footer: fee dues notice
    const pageH = doc.internal.pageSize.getHeight();
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.3);
    doc.line(M, pageH - 28, W - M, pageH - 28);
    const clearance = settings.fee_clearance_date ? fmtDateFull(settings.fee_clearance_date) : fmtDateFull(startDate);
    doc.setFont(font, "italic");
    doc.setFontSize(10);
    doc.setTextColor(80, 80, 80);
    const feeNote =
      `Fee Dues: All pending school/institutional dues prior to ${clearance} must be cleared ` +
      `to receive the Admit Card from the administrative office.`;
    doc.text(doc.splitTextToSize(feeNote, W - M * 2) as string[], M, pageH - 22);

    const gradePart = gradeFilter === "All" ? "all" : `grade-${gradeFilter}`;
    doc.save(`exam-schedule-${safeFilenamePart(gradePart, "all")}-${safeFilenamePart(exam.academic_year, "year")}.pdf`);
  }

  return (
    <div className="space-y-6">
      <header className="glass-panel no-print p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Exam Schedules</h1>
          <p className="text-sm text-on-surface/60">Manage and organize official examination routines</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <GlassButton onClick={() => { setEditingExam(null); setNewExamName(""); setCreateOpen(true); }}>
            <Icon name="add" className="h-5 w-5" />
            Create Exam
          </GlassButton>
          {examId && (
            <>
              <GlassButton variant="ghost" onClick={() => {
                const ex = exams.find((x) => x.id === examId);
                if (!ex) return;
                setEditingExam(ex);
                setNewExamName(ex.name);
                setAcademicYear(ex.academic_year);
                setCreateOpen(true);
              }}>Edit Exam</GlassButton>
              <GlassButton variant="danger" onClick={() => setConfirmDeleteExam(true)}>Delete Exam</GlassButton>
            </>
          )}
        </div>
      </header>

      {error && (
        <div className="no-print space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}

      <GlassCard className="p-4 sm:p-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap gap-2">
            <Select className="!w-auto" value={examId} onChange={(e) => setExamId(e.target.value)}>
              {exams.length === 0 && <option>No exams yet</option>}
              {exams.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </Select>
            <Select className="!w-auto" value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)}>
              <option>All</option>
              {classes
                .map((c) => c.name.replace(/\D/g, ""))
                .filter((v, i, a) => v && a.indexOf(v) === i)
                .map((g) => (
                  <option key={g}>{g}</option>
                ))}
            </Select>
          </div>
          {exams.length > 0 && (
            <div className="flex gap-2">
              <GlassButton
                onClick={() => {
                  setSlot({ id: "", subject_id: "", date: todayLocal(), start: "09:00", end: "12:00", class_ids: [], room: "", invigilator: "" });
                  setError("");
                  setSlotOpen(true);
                }}
              >
                <Icon name="add" className="h-5 w-5" />
                Add Session
              </GlassButton>
              <GlassButton variant="ghost" onClick={() => setBulkOpen(true)}>
                <Icon name="playlist_add" className="h-5 w-5" />
                Bulk Add
              </GlassButton>
              <GlassButton variant="ghost" onClick={onDownloadPDF} disabled={sorted.length === 0} title={sorted.length === 0 ? "Add sessions before downloading the routine" : undefined}>
                <Icon name="download" className="h-5 w-5" />
                Download PDF
              </GlassButton>
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-2" role="status" aria-label="Loading exam schedules"><Skeleton className="h-48 w-full" /></div>
        ) : sorted.length === 0 ? (
          <p className="text-sm text-on-surface/60 py-8 text-center">
            {exams.length === 0 ? "Create an exam to begin scheduling." : "No sessions for this selection yet."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[520px]">
                <thead>
                  <tr className="text-left text-xs text-on-surface/50 border-b border-on-surface/10">
                    <th className="py-2 pr-2">Date</th>
                    <th className="py-2 pr-2">Time</th>
                    <th className="py-2 pr-2">Subject</th>
                    <th className="py-2 pr-2">Class</th>
                    <th className="py-2 pr-2 hidden md:table-cell">Venue</th>
                    <th className="py-2 pr-2 hidden lg:table-cell">Invigilator</th>
                    <th className="py-2 print:hidden"></th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((s) => (
                    <tr key={s.id} className="border-b border-on-surface/5 align-top">
                      <td className="py-3 pr-2">
                        <p className="font-medium text-on-surface">{dayName(s.date)}</p>
                        <p className="text-xs text-on-surface/50">{fmtDate(s.date)}</p>
                      </td>
                      <td className="py-3 pr-2 text-on-surface/80">{s.start} – {s.end}</td>
                      <td className="py-3 pr-2 font-medium">{subjName(s.subject_id)}</td>
                      <td className="py-3 pr-2 max-w-40">
                        <div className="flex flex-wrap gap-1">
                          {s.class_ids.map((cid) => (
                            <StatusPill key={cid} tone="neutral">{className(cid)}</StatusPill>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-2 hidden md:table-cell text-on-surface/70">{s.room || "—"}</td>
                      <td className="py-3 pr-2 hidden lg:table-cell text-on-surface/70">{s.invigilator || "—"}</td>
                      <td className="py-3 text-right whitespace-nowrap print:hidden">
                        <button
                          onClick={() => openEdit(s)}
                          className="text-on-surface/40 hover:text-primary transition mr-3"
                          aria-label={`Edit ${subjName(s.subject_id)} session`}
                        >
                          <Icon name="edit" className="h-5 w-5" />
                        </button>
                        <button
                          onClick={() => setConfirmDel(s.id)}
                          className="text-on-surface/40 hover:text-error transition"
                          aria-label={`Delete ${subjName(s.subject_id)} session`}
                        >
                          <Icon name="delete" className="h-5 w-5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-4 print:hidden">
              <GlassButton variant="ghost" onClick={() => window.print()}>
                <Icon name="print" className="h-5 w-5" />
                Print Routine
              </GlassButton>
            </div>
          </>
        )}
      </GlassCard>

      {/* ── Create exam modal ───────────────────────────────── */}
      <Modal open={createOpen} onClose={() => { setCreateOpen(false); setEditingExam(null); }} title={editingExam ? "Edit Exam" : "Create Exam"}>
        <form className="space-y-4" onSubmit={onCreateExam}>
          <Field label="Exam Name *">
            <Input placeholder="e.g. Mid-Term 2026" value={newExamName} onChange={(e) => setNewExamName(e.target.value)} required />
          </Field>
          <Field label="Academic Year">
            <Input placeholder="e.g. 2025" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
          </Field>
          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">{error}</p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</GlassButton>
            <GlassButton type="submit" disabled={saving} title={saving ? "Saving…" : undefined}>{editingExam ? "Save Exam" : "Create Exam"}</GlassButton>
          </div>
        </form>
      </Modal>

      {/* ── Add session modal ───────────────────────────────── */}
      <Modal open={slotOpen} onClose={() => setSlotOpen(false)} title={slot.id ? "Edit Exam Session" : "Add Exam Session"}>
        <form className="space-y-4" onSubmit={onAddSlot}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Date *">
              <Input type="date" value={slot.date} onChange={(e) => setSlot((s) => ({ ...s, date: e.target.value }))} />
            </Field>
            <Field label="Start">
              <Input type="time" value={slot.start} onChange={(e) => setSlot((s) => ({ ...s, start: e.target.value }))} />
            </Field>
            <Field label="End">
              <Input type="time" value={slot.end} onChange={(e) => setSlot((s) => ({ ...s, end: e.target.value }))} />
            </Field>
          </div>

          <Field label="Subject *">
            <Select value={slot.subject_id} onChange={(e) => setSlot((s) => ({ ...s, subject_id: e.target.value }))}>
              <option value="">Select subject…</option>
              {subjects.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Room / Venue">
              <Input placeholder="e.g. Hall A" value={slot.room} onChange={(e) => setSlot((s) => ({ ...s, room: e.target.value }))} />
            </Field>
            <Field label="Invigilator">
              <Input placeholder="Teacher name" value={slot.invigilator} onChange={(e) => setSlot((s) => ({ ...s, invigilator: e.target.value }))} />
            </Field>
          </div>

          <div>
            <p className="text-xs font-medium text-on-surface/70 mb-2">Classes *</p>
            <div className="grid grid-cols-3 gap-2">
              {classes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleClass(c.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs transition ${
                    slot.class_ids.includes(c.id)
                      ? "border-primary bg-primary/15 text-primary font-semibold"
                      : "border-slate-200 hover:bg-slate-50 text-on-surface/70"
                  }`}
                >
                  {c.name.replace("Grade ", "")} {c.section}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">{error}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setSlotOpen(false)}>Cancel</GlassButton>
            <GlassButton type="submit" disabled={saving}>{slot.id ? "Save Changes" : "Add Session"}</GlassButton>
          </div>
        </form>
      </Modal>

      {/* ── Bulk add sessions modal ─────────────────────────── */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Add Sessions" wide>
        <form className="space-y-4" onSubmit={onAddBulk}>
          <div>
            <p className="text-xs font-medium text-on-surface/70 mb-2">Classes *</p>
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleBulkClass(c.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs transition ${
                    bulkClasses.includes(c.id)
                      ? "border-primary bg-primary/15 text-primary font-semibold"
                      : "border-slate-200 hover:bg-slate-50 text-on-surface/70"
                  }`}
                >
                  {c.name.replace("Grade ", "")} {c.section}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {bulkRows.map((r, i) => (
              <div key={i} className="grid grid-cols-2 md:grid-cols-7 gap-2 items-end">
                <Field label="Date *">
                  <Input type="date" value={r.date} onChange={(e) => updateBulkRow(i, { date: e.target.value })} />
                </Field>
                <Field label="Start">
                  <Input type="time" value={r.start} onChange={(e) => updateBulkRow(i, { start: e.target.value })} />
                </Field>
                <Field label="End">
                  <Input type="time" value={r.end} onChange={(e) => updateBulkRow(i, { end: e.target.value })} />
                </Field>
                <Field label="Subject *">
                  <Select value={r.subject_id} onChange={(e) => updateBulkRow(i, { subject_id: e.target.value })}>
                    <option value="">Select subject…</option>
                    {subjects.map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Room / Venue">
                  <Input placeholder="Hall A" value={r.room} onChange={(e) => updateBulkRow(i, { room: e.target.value })} />
                </Field>
                <Field label="Invigilator">
                  <Input placeholder="Teacher" value={r.invigilator} onChange={(e) => updateBulkRow(i, { invigilator: e.target.value })} />
                </Field>
                <div className="flex justify-end pb-1">
                  <button
                    type="button"
                    onClick={() => setBulkRows((rs) => rs.filter((_, j) => j !== i))}
                    disabled={bulkRows.length === 1}
                    title={bulkRows.length === 1 ? "At least one row is required" : undefined}
                    className="text-on-surface/40 hover:text-error transition disabled:opacity-40 disabled:cursor-not-allowed"
                    aria-label="Remove row"
                  >
                    <Icon name="remove" className="h-5 w-5" />
                  </button>
                </div>
              </div>
            ))}
            <GlassButton type="button" variant="ghost" onClick={() => setBulkRows((rs) => [...rs, emptyBulkRow()])}>
              <Icon name="add" className="h-5 w-5" />
              Add Row
            </GlassButton>
          </div>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">{error}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setBulkOpen(false)}>Cancel</GlassButton>
            <GlassButton type="submit">Add Sessions</GlassButton>
          </div>
        </form>
      </Modal>

      <Modal open={confirmDeleteExam} onClose={() => setConfirmDeleteExam(false)} title="Delete exam?">
        <p className="text-sm text-on-surface/70 mb-6">
          This deletes {exams.find((x) => x.id === examId)?.name ?? "the exam"} and all its
          sessions. Marks already recorded are not deleted.
        </p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirmDeleteExam(false)}>Cancel</GlassButton>
          <GlassButton variant="danger" onClick={async () => {
            try {
              await deleteExam(examId);
              setConfirmDeleteExam(false);
              setExamId("");
              load();
            } catch (err) {
              setError((err as Error).message || "Could not delete the exam.");
            }
          }}>Delete exam</GlassButton>
        </div>
      </Modal>

      {/* ── Delete session ──────────────────────────────────── */}
      <Modal open={!!confirmDel} onClose={() => setConfirmDel("")} title="Delete session?">
        <p className="text-sm text-on-surface/70 mb-6">This permanently removes the exam session from the schedule.</p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirmDel("")}>Cancel</GlassButton>
          <GlassButton
            variant="danger"
            onClick={async () => {
              try {
                await deleteExamSession(confirmDel);
                setConfirmDel("");
                load();
              } catch (err) {
                setError((err as Error).message || "Could not delete the session.");
              }
            }}
          >
            Delete
          </GlassButton>
        </div>
      </Modal>
    </div>
  );
}