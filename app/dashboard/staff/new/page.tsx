"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addStaff, uploadStaffPhoto } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Field, GlassButton, GlassCard, Input, PhotoUpload, Select } from "@/components/ui";

export default function NewStaffPage() {
  const router = useRouter();
  const scope = useTeacherScope();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    role: "",
    department: "",
    email: "",
    phone: "",
    joined: "",
    status: "active" as "active" | "on_leave" | "inactive",
    photo_url: "",
    basic_salary: "",
    allowances: "",
    deductions: "",
  });

  useEffect(() => {
    if (scope.ready && scope.role && scope.role !== "Admin") router.replace("/dashboard/staff");
  }, [scope.ready, scope.role, router]);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || !form.role.trim()) {
      setError("Name and role are required.");
      return;
    }
    setSaving(true);
    try {
      const id = await addStaff({
        name: form.name.trim(),
        role: form.role.trim(),
        department: form.department.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        joined: form.joined,
        status: form.status,
        photo_url: form.photo_url,
        ...(form.basic_salary.trim() ? { basic_salary: Math.max(0, Number(form.basic_salary) || 0) } : {}),
        allowances: Math.max(0, Number(form.allowances) || 0),
        deductions: Math.max(0, Number(form.deductions) || 0),
      });
      router.push(`/dashboard/staff/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <header className="glass-panel p-4 flex items-center justify-between">
        <div>
          <Link
            href="/dashboard/staff"
            className="text-xs text-primary flex items-center gap-1 mb-1 hover:text-tertiary"
          >
            <Icon name="arrow_back" className="h-3.5 w-3.5" />
            Staff
          </Link>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Add Staff Member</h1>
        </div>
      </header>

      <GlassCard className="p-6">
        <form className="space-y-5" onSubmit={onSubmit}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full name *">
              <Input
                placeholder="e.g. Maya Gurung"
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                required
              />
            </Field>
            <Field label="Role / Designation *">
              <Input
                placeholder="e.g. Teacher, Administrator"
                value={form.role}
                onChange={(e) => set("role", e.target.value)}
                required
              />
            </Field>
            <Field label="Department">
              <Input
                placeholder="e.g. Mathematics"
                value={form.department}
                onChange={(e) => set("department", e.target.value)}
              />
            </Field>
            <Field label="Date joined">
              <Input
                type="date"
                value={form.joined}
                onChange={(e) => set("joined", e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <Input
                placeholder="e.g. 98XXXXXXXX"
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                placeholder="staff@school.edu"
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="on_leave">On leave</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>

            <Field label="Basic salary (रु/month)">
              <Input type="number" min={0} placeholder="Leave blank if not set yet" value={form.basic_salary} onChange={(e) => set("basic_salary", e.target.value)} />
            </Field>
            <Field label="Allowances (रु/month)">
              <Input type="number" min={0} placeholder="0" value={form.allowances} onChange={(e) => set("allowances", e.target.value)} />
            </Field>
            <Field label="Deductions (रु/month)">
              <Input type="number" min={0} placeholder="0" value={form.deductions} onChange={(e) => set("deductions", e.target.value)} />
            </Field>
            <Field label="Photo" className="sm:col-span-2">
              <PhotoUpload
                value={form.photo_url}
                onFile={async (file) => {
                  const url = await uploadStaffPhoto(file);
                  set("photo_url", url);
                  return url;
                }}
                alt="Staff photo"
              />
            </Field>
          </div>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Link href="/dashboard/staff">
              <GlassButton type="button" variant="ghost">
                Cancel
              </GlassButton>
            </Link>
            <GlassButton type="submit" disabled={saving}>
              {saving ? (
                <Icon name="progress_activity" className="h-5 w-5 animate-spin" />
              ) : (
                <Icon name="save" className="h-5 w-5" />
              )}
              Save Member
            </GlassButton>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}