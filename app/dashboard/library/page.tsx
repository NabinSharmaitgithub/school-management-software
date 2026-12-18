"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import {
  listBooks,
  addBook,
  updateBook,
  deleteBook,
  listLoans,
  issueBook,
  returnLoan,
  collectLoanFine,
  studentNames,
} from "@/lib/data";
import type { Book, Loan } from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Input, Modal, Select, Skeleton, StatusPill } from "@/components/ui";
import { addDaysToDateString, daysBetweenDateStrings, num, todayLocal } from "@/lib/utils";

const FINE_PER_DAY = 5; // रु
const GENRES = ["Fiction", "Non-Fiction", "Science", "Science Fiction", "History", "Fantasy"];

const today = todayLocal;
const addDays = addDaysToDateString;
const daysBetween = daysBetweenDateStrings;

/** Total fine accrued on a loan as of `todayIso`. */
function fineFor(loan: Loan, todayIso: string): number {
  if (loan.returned_date) return num(loan.fine);
  const days = daysBetween(loan.due_date, todayIso);
  return Math.max(num(loan.fine), days > 0 ? days * FINE_PER_DAY : 0);
}

/** Fine still owed: accrued minus what was already collected (once). */
function outstandingFine(loan: Loan, todayIso: string): number {
  const collected = num(loan.fine_paid_amount) || (loan.fine_paid ? num(loan.fine) : 0);
  return Math.max(0, fineFor(loan, todayIso) - collected);
}

type Tab = "catalog" | "borrowing" | "fines";

export default function LibraryPage() {
  const [tab, setTab] = useState<Tab>("catalog");
  const [books, setBooks] = useState<Book[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Catalog filters
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("All Genres");
  const [avail, setAvail] = useState("All");

  // Add book modal
  const [addOpen, setAddOpen] = useState(false);
  const [editBookId, setEditBookId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [bookForm, setBookForm] = useState({ title: "", author: "", isbn: "", genre: "Fiction", copies: "1" });

  // Issue / return modals
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({ book_id: "", student_id: "", due_days: "14" });
  const [returnLoanId, setReturnLoanId] = useState("");
  const [returnOpen, setReturnOpen] = useState(false);

  // Fines
  const [collectId, setCollectId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = async () => {
    try {
      const [b, l, n] = await Promise.all([listBooks(), listLoans(), studentNames()]);
      setBooks(b);
      setLoans(l);
      setNames(n);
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

  /** Active copies remaining per book (copies minus outstanding loans). */
  const remaining = useMemo(() => {
    const active = loans.filter((l) => !l.returned_date);
    const out: Record<string, number> = {};
    for (const b of books) out[b.id] = b.copies;
    for (const l of active) if (out[l.book_id] !== undefined) out[l.book_id] -= 1;
    return out;
  }, [books, loans]);

  const bookName = (id: string) => books.find((b) => b.id === id)?.title ?? id;

  const filteredBooks = useMemo(() => {
    return books.filter((b) => {
      const q = search.trim().toLowerCase();
      if (q && !`${b.title} ${b.author} ${b.isbn ?? ""}`.toLowerCase().includes(q)) return false;
      if (genre !== "All Genres" && b.genre !== genre) return false;
      if (avail === "Available" && (remaining[b.id] ?? 0) <= 0) return false;
      if (avail === "Issued" && (remaining[b.id] ?? 0) >= b.copies) return false;
      return true;
    });
  }, [books, search, genre, avail, remaining]);

  const activeLoanList = useMemo(
    () => loans.filter((l) => !l.returned_date),
    [loans]
  );

  const fines = useMemo(() => {
    const now = today();
    return loans
      .map((l) => ({ loan: l, fine: outstandingFine(l, now), active: !l.returned_date }))
      .filter((f) => f.fine > 0);
  }, [loans]);

  const totalOutstanding = fines.reduce((s, f) => s + f.fine, 0);
  // No collection date is stored on loans, so this is all-time, labelled as such.
  const collectedAllTime = loans.reduce(
    (s, l) => s + (num(l.fine_paid_amount) || (l.fine_paid ? num(l.fine) : 0)),
    0
  );

  async function onAddBook(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError("");
    const copies = Number(bookForm.copies);
    if (!bookForm.title.trim() || !bookForm.author.trim() || !isFinite(copies) || copies < 1) {
      setError("Title, author and a positive copy count are required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: bookForm.title.trim(),
        author: bookForm.author.trim(),
        isbn: bookForm.isbn.trim() || undefined,
        genre: bookForm.genre,
        copies,
      };
      if (editBookId) await updateBook(editBookId, payload);
      else await addBook(payload);
      setAddOpen(false);
      setEditBookId(null);
      setBookForm({ title: "", author: "", isbn: "", genre: "Fiction", copies: "1" });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onIssue(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError("");
    const remainingCount = remaining[issueForm.book_id] ?? 0;
    if (!issueForm.book_id || !issueForm.student_id) {
      setError("Pick a book and a student to issue it to.");
      return;
    }
    if (remainingCount <= 0) {
      setError("No copies of this book are available right now.");
      return;
    }
    setSaving(true);
    try {
      const issued = today();
      await issueBook(
        issueForm.book_id,
        issueForm.student_id,
        issued,
        addDays(issued, Number(issueForm.due_days) || 14)
      );
      setIssueOpen(false);
      setIssueForm({ book_id: "", student_id: "", due_days: "14" });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // Return is by loan (book + borrower), not by book: several students may
  // hold copies of the same title.
  const selectedReturnLoan = loans.find((l) => l.id === returnLoanId && !l.returned_date);

  async function onReturn() {
    if (saving) return;
    setError("");
    const loan = selectedReturnLoan;
    if (!loan) {
      setError("That book has no active loan to return.");
      return;
    }
    setSaving(true);
    try {
      const now = today();
      const fine = fineFor(loan, now);
      await returnLoan(loan.id, now, fine, outstandingFine(loan, now) === 0 && fine > 0);
      setReturnOpen(false);
      setReturnLoanId("");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onCollect() {
    if (!collectId || saving) return;
    const loan = loans.find((l) => l.id === collectId);
    if (!loan) return;
    setSaving(true);
    setError("");
    try {
      await collectLoanFine(loan.id, fineFor(loan, today()));
      setCollectId(null);
      load();
    } catch (err) {
      setError((err as Error).message);
      setCollectId(null);
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!confirmDelete) return;
    try {
      await deleteBook(confirmDelete);
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError((err as Error).message || "Could not delete the book.");
    }
  }

  const studentOptions = Object.entries(names)
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => ({ id, name }));

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Library</h1>
          <p className="text-sm text-on-surface/60">
            {loading ? "Loading…" : `${books.length} titles · ${activeLoanList.length} books on loan`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            variant="ghost"
            onClick={() => setTab("catalog")}
            className={tab === "catalog" ? "bg-primary/15 text-primary font-semibold" : ""}
          >
            Catalog
          </GlassButton>
          <GlassButton
            variant="ghost"
            onClick={() => setTab("borrowing")}
            className={tab === "borrowing" ? "bg-primary/15 text-primary font-semibold" : ""}
          >
            Borrowing
          </GlassButton>
          <GlassButton
            variant="ghost"
            onClick={() => setTab("fines")}
            className={tab === "fines" ? "bg-primary/15 text-primary font-semibold" : ""}
          >
            Fines
          </GlassButton>
        </div>
      </header>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading library"><Skeleton className="h-64 w-full" /></div>
      ) : (
        <>
          {/* ── Catalog ─────────────────────────────────────────── */}
          {tab === "catalog" && (
            <GlassCard className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-bold tracking-tight text-on-surface">Library Catalog</h2>
                  <p className="text-xs text-on-surface/60">
                    Manage and browse the school&apos;s collection.
                  </p>
                </div>
                <GlassButton onClick={() => { setEditBookId(null); setBookForm({ title: "", author: "", isbn: "", genre: "Fiction", copies: "1" }); setAddOpen(true); }}>
                  <Icon name="add" className="h-5 w-5" />
                  Add New Book
                </GlassButton>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
                <Field label="Search">
                  <Input
                    placeholder="Search title, author or ISBN…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </Field>
                <Field label="Genre">
                  <Select value={genre} onChange={(e) => setGenre(e.target.value)}>
                    {["All Genres", ...GENRES].map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Availability">
                  <Select value={avail} onChange={(e) => setAvail(e.target.value)}>
                    {["All", "Available", "Issued"].map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </Select>
                </Field>
              </div>

              {filteredBooks.length === 0 ? (
                <p className="text-sm text-on-surface/60 py-8 text-center">
                  No books match your filters yet. Click &ldquo;Add New Book&rdquo; to add the first
                  title.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredBooks.map((b) => {
                    const left = remaining[b.id] ?? 0;
                    const out = b.copies - left;
                    return (
                      <div key={b.id} className="relative glass-panel p-4">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <Icon name="menu_book" className="h-7 w-7 text-primary/60" />
                          {left > 0 ? (
                            <StatusPill tone="success">Available</StatusPill>
                          ) : (
                            <StatusPill tone="warning">Issued</StatusPill>
                          )}
                        </div>
                        <h3 className="font-semibold text-on-surface leading-snug">{b.title}</h3>
                        <p className="text-xs text-on-surface/60 mt-0.5">
                          {b.author} · {b.genre}
                        </p>
                        <p className="text-xs text-on-surface/50 mt-1">
                          {b.isbn ? `${b.isbn} · ` : ""}
                          {left} of {b.copies} available
                        </p>
                        <div className="absolute top-2 right-2 flex gap-1">
                          <button
                            onClick={() => {
                              setEditBookId(b.id);
                              setBookForm({ title: b.title, author: b.author, isbn: b.isbn ?? "", genre: b.genre, copies: String(b.copies) });
                              setAddOpen(true);
                            }}
                            className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/40 hover:text-primary"
                            aria-label={`Edit ${b.title}`}
                          >
                            <Icon name="edit" className="h-[18px] w-[18px]" />
                          </button>
                          <button
                            onClick={() => setConfirmDelete(b.id)}
                            className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/40 hover:text-rose"
                            aria-label={`Delete ${b.title}`}
                          >
                            <Icon name="delete" className="h-[18px] w-[18px]" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </GlassCard>
          )}

          {/* ── Borrowing ───────────────────────────────────────── */}
          {tab === "borrowing" && (
            <>
              <GlassCard className="p-4 sm:p-6">
                <h2 className="text-base font-semibold mb-1">Borrowing Operations</h2>
                <p className="text-xs text-on-surface/60 mb-5">
                  Manage book issuing and returns efficiently.
                </p>
                <div className="flex flex-wrap gap-3">
                  <GlassButton onClick={() => setIssueOpen(true)}>
                    <Icon name="book_4" className="h-5 w-5" />
                    Issue Book
                  </GlassButton>
                  <GlassButton variant="ghost" onClick={() => setReturnOpen(true)}>
                    <Icon name="assignment_return" className="h-5 w-5" />
                    Return Book
                  </GlassButton>
                </div>

                <div className="mt-6">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm font-medium text-on-surface">Active Loans</p>
                    <span className="text-xs text-on-surface/50">
                      {activeLoanList.length} active
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[560px]">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                          <th className="pb-3 pr-4">Book Title</th>
                          <th className="pb-3 pr-4">Borrower</th>
                          <th className="pb-3 pr-4 hidden sm:table-cell">Issue Date</th>
                          <th className="pb-3 pr-4 hidden md:table-cell">Due Date</th>
                          <th className="pb-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeLoanList.length === 0 && (
                          <tr>
                            <td className="py-3 text-on-surface/60" colSpan={5}>
                              No active loans. Use &ldquo;Issue Book&rdquo; to lend a title.
                            </td>
                          </tr>
                        )}
                        {activeLoanList.map((l) => {
                          const overdue = daysBetween(l.due_date, today()) > 0;
                          return (
                            <tr
                              key={l.id}
                              className="border-t border-on-surface/10 hover:bg-slate-50"
                            >
                              <td className="py-3 pr-4 font-medium text-on-surface">
                                {bookName(l.book_id)}
                              </td>
                              <td className="py-3 pr-4 text-on-surface/70">
                                {names[l.student_id] ?? l.student_id}
                              </td>
                              <td className="py-3 pr-4 hidden sm:table-cell text-on-surface/70">
                                {l.issued_date}
                              </td>
                              <td className="py-3 pr-4 hidden md:table-cell text-on-surface/70">
                                {l.due_date}
                              </td>
                              <td className="py-3 text-right">
                                {overdue ? (
                                  <StatusPill tone="error">Overdue</StatusPill>
                                ) : (
                                  <StatusPill tone="success">On Time</StatusPill>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </GlassCard>
            </>
          )}

          {/* ── Fines ───────────────────────────────────────────── */}
          {tab === "fines" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <GlassCard className="p-4">
                  <p className="text-xs text-on-surface/60 flex items-center gap-1.5">
                    <Icon name="warning" className="h-[18px] w-[18px] text-warning" />
                    Total Outstanding Fines
                  </p>
                  <p className="text-2xl font-bold text-on-surface mt-1">
                    रु{totalOutstanding.toLocaleString("en-IN")}
                  </p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-xs text-on-surface/60 flex items-center gap-1.5">
                    <Icon name="check_circle" className="h-[18px] w-[18px] text-success" />
                    Collected (all time)
                  </p>
                  <p className="text-2xl font-bold text-on-surface mt-1">
                    रु{collectedAllTime.toLocaleString("en-IN")}
                  </p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-xs text-on-surface/60 flex items-center gap-1.5">
                    <Icon name="auto_stories" className="h-[18px] w-[18px] text-primary" />
                    Active Fines
                  </p>
                  <p className="text-2xl font-bold text-on-surface mt-1">{fines.length}</p>
                </GlassCard>
              </div>

              <GlassCard className="p-4 sm:p-6">
                <h2 className="text-base font-semibold mb-1">Fine Management</h2>
                <p className="text-xs text-on-surface/60 mb-1">
                  Overview and collection of outstanding library dues (रु{FINE_PER_DAY}/day overdue).
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[560px]">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                        <th className="pb-3 pr-4">Borrower</th>
                        <th className="pb-3 pr-4">Book Title</th>
                        <th className="pb-3 pr-4 hidden sm:table-cell">Days Overdue</th>
                        <th className="pb-3 pr-4 text-right">Fine Amount</th>
                        <th className="pb-3 pr-4">Status</th>
                        <th className="pb-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fines.length === 0 && (
                        <tr>
                          <td className="py-3 text-on-surface/60" colSpan={6}>
                            No outstanding fines. All loans are on time or settled.
                          </td>
                        </tr>
                      )}
                      {fines.map(({ loan: l, fine, active }) => {
                        const days = l.returned_date
                          ? Math.max(0, daysBetween(l.due_date, l.returned_date))
                          : Math.max(0, daysBetween(l.due_date, today()));
                        const returnId = l.id;
                        return (
                          <tr key={l.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                            <td className="py-3 pr-4 font-medium text-on-surface">
                              {names[l.student_id] ?? l.student_id}
                            </td>
                            <td className="py-3 pr-4 text-on-surface/70">{bookName(l.book_id)}</td>
                            <td className="py-3 pr-4 hidden sm:table-cell text-on-surface/70">
                              {days} Days
                            </td>
                            <td className="py-3 pr-4 text-right font-semibold text-error">
                              रु{fine.toLocaleString("en-IN")}
                            </td>
                            <td className="py-3 pr-4">
                              {active ? (
                                <StatusPill tone="error">Overdue · on loan</StatusPill>
                              ) : (
                                <StatusPill tone="warning">Returned · unpaid</StatusPill>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <GlassButton
                                variant="ghost"
                                onClick={() => setCollectId(returnId)}
                              >
                                Collect
                              </GlassButton>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            </>
          )}
        </>
      )}

      {/* ── Add new book modal ─────────────────────────────────── */}
      <Modal open={addOpen} onClose={() => { setAddOpen(false); setEditBookId(null); }} title={editBookId ? "Edit Book" : "Add New Book"}>
        <form className="space-y-4" onSubmit={onAddBook}>
          <Field label="Book Title *">
            <Input
              placeholder="e.g. The Great Gatsby"
              value={bookForm.title}
              onChange={(e) => setBookForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </Field>
          <Field label="Author *">
            <Input
              placeholder="e.g. F. Scott Fitzgerald"
              value={bookForm.author}
              onChange={(e) => setBookForm((f) => ({ ...f, author: e.target.value }))}
              required
            />
          </Field>
          <Field label="ISBN">
            <Input
              placeholder="e.g. 978-3-16-148410-0"
              value={bookForm.isbn}
              onChange={(e) => setBookForm((f) => ({ ...f, isbn: e.target.value }))}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Genre">
              <Select
                value={bookForm.genre}
                onChange={(e) => setBookForm((f) => ({ ...f, genre: e.target.value }))}
              >
                {GENRES.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            </Field>
            <Field label="Copies Count *">
              <Input
                type="number"
                min="1"
                step="1"
                value={bookForm.copies}
                onChange={(e) => setBookForm((f) => ({ ...f, copies: e.target.value }))}
                required
              />
            </Field>
          </div>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save Book"}
            </GlassButton>
          </div>
        </form>
      </Modal>

      {/* ── Issue book modal ───────────────────────────────────── */}
      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue Book">
        <form className="space-y-4" onSubmit={onIssue}>
          <Field label="Book *">
            <Select
              value={issueForm.book_id}
              onChange={(e) => setIssueForm((f) => ({ ...f, book_id: e.target.value, student_id: "" }))}
            >
              <option value="">Select a book…</option>
              {books.map((b) => (
                <option key={b.id} value={b.id} disabled={(remaining[b.id] ?? 0) <= 0}>
                  {b.title} · {remaining[b.id] ?? 0} left
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Student *">
            <Select
              value={issueForm.student_id}
              onChange={(e) => setIssueForm((f) => ({ ...f, student_id: e.target.value }))}
            >
              <option value="">Select student…</option>
              {studentOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Loan period">
            <Select
              value={issueForm.due_days}
              onChange={(e) => setIssueForm((f) => ({ ...f, due_days: e.target.value }))}
            >
              {["7", "14", "21", "30"].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </Select>
          </Field>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setIssueOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? "Issuing…" : "Issue Book"}
            </GlassButton>
          </div>
        </form>
      </Modal>

      {/* ── Return book modal ──────────────────────────────────── */}
      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title="Return Book">
        <div className="space-y-4">
          <Field label="Loan (book · borrower) *">
            <Select value={returnLoanId} onChange={(e) => setReturnLoanId(e.target.value)}>
              <option value="">Select a loan…</option>
              {activeLoanList.map((l) => (
                <option key={l.id} value={l.id}>
                  {bookName(l.book_id)} · {names[l.student_id] ?? l.student_id} · due {l.due_date}
                </option>
              ))}
            </Select>
          </Field>

          {selectedReturnLoan && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm space-y-1">
              <p className="text-on-surface/70">
                Current Borrower:{" "}
                <span className="font-medium text-on-surface">
                  {names[selectedReturnLoan.student_id] ?? selectedReturnLoan.student_id}
                </span>
              </p>
              <p className="text-on-surface/70">Due Date: {selectedReturnLoan.due_date}</p>
              <p className="text-on-surface/70">
                Outstanding Fine:{" "}
                <span className="font-semibold text-error">
                  रु{outstandingFine(selectedReturnLoan, today()).toLocaleString("en-IN")}
                </span>
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton variant="ghost" onClick={() => setReturnOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton onClick={onReturn} disabled={saving || !returnLoanId}>
              {saving ? "Processing…" : "Process Return"}
            </GlassButton>
          </div>
        </div>
      </Modal>

      {/* ── Confirm collect fine ────────────────────────────────── */}
      <Modal open={!!collectId} onClose={() => setCollectId(null)} title="Collect fine?">
        {(() => {
          const loan = loans.find((l) => l.id === collectId);
          const amount = loan ? outstandingFine(loan, today()) : 0;
          return (
            <>
              <p className="text-sm text-on-surface/70 mb-6">
                Mark the <span className="font-semibold text-on-surface">रु{amount}</span> overdue
                fine for <span className="font-medium text-on-surface">{bookName(loan?.book_id ?? "")}</span>{" "}
                as collected. The book stays on loan until returned.
              </p>
              <div className="flex justify-end gap-3">
                <GlassButton variant="ghost" onClick={() => setCollectId(null)}>
                  Cancel
                </GlassButton>
                <GlassButton onClick={onCollect} disabled={saving}>Collect</GlassButton>
              </div>
            </>
          );
        })()}
      </Modal>

      {/* ── Confirm delete book ─────────────────────────────────── */}
      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Delete book?">
        {error && <Alert message={error} type="error" />}
        <p className="text-sm text-on-surface/70 mb-6">
          This permanently removes the title from the catalog. Books with active loans cannot be deleted.
        </p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirmDelete(null)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" onClick={onDelete}>
            Delete
          </GlassButton>
        </div>
      </Modal>
    </div>
  );
}