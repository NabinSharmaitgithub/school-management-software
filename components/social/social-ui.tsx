"use client";

/** Shared bits for the social dashboard pages: sub-navigation, status pills
 *  and the role gate (Admin + Teacher; publishing itself is admin-only and
 *  enforced again server-side). */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarDays, Megaphone, PenLine } from "lucide-react";
import { Alert, PageHeader, StatusPill, type PillTone } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { PLATFORMS, isPlatformId, type PlatformId, type PostStatus } from "@/lib/social";
import { cn } from "@/lib/cn";

export const SOCIAL_TABS = [
  { href: "/dashboard/social", label: "Accounts & Queue", icon: Megaphone },
  { href: "/dashboard/social/composer", label: "Composer", icon: PenLine },
  { href: "/dashboard/social/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/dashboard/social/analytics", label: "Analytics", icon: BarChart3 },
] as const;

export function SocialHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div className="space-y-4">
      <PageHeader title={title} description={description} actions={actions} />
      <nav aria-label="Social media sections" className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface-muted p-1">
        {SOCIAL_TABS.map((tab) => {
          const active =
            tab.href === "/dashboard/social"
              ? pathname === tab.href
              : pathname.startsWith(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-on-surface-v2 hover:bg-surface hover:text-on-surface"
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

const STATUS_TONES: Record<PostStatus, PillTone> = {
  draft: "neutral",
  pending_approval: "warning",
  approved: "info",
  scheduled: "info",
  queued: "info",
  publishing: "warning",
  published: "success",
  partial: "warning",
  failed: "error",
};

export function PostStatusPill({ status }: { status: PostStatus }) {
  const label = typeof status === "string" && status ? status : "unknown";
  return (
    <StatusPill tone={STATUS_TONES[status] ?? "neutral"} dot>
      {label.replace(/_/g, " ")}
    </StatusPill>
  );
}

export function PlatformPills({ platforms }: { platforms: PlatformId[] }) {
  // Stored platform lists may contain unknown values (rules bound only the
  // list length): skip anything unrecognised instead of crashing the page.
  const known = [...new Set((platforms ?? []).filter(isPlatformId))];
  return (
    <span className="inline-flex flex-wrap gap-1">
      {known.map((p) => (
        <StatusPill key={p} tone="neutral">
          {PLATFORMS[p].label}
        </StatusPill>
      ))}
    </span>
  );
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Role gate wrapper. Renders children only for Admin/Teacher. */
export function SocialGate({
  children,
}: {
  children: (access: { isAdmin: boolean; role: string | null }) => React.ReactNode;
}) {
  const scope = useTeacherScope();
  if (!scope.ready) {
    return (
      <p role="status" className="text-sm text-muted">
        Loading…
      </p>
    );
  }
  if (scope.error) {
    return (
      <Alert
        type="error"
        message={`Could not look up your account role, so social access cannot be checked: ${scope.error} Reload the page; if it persists, ask an admin to check your provisioned account.`}
      />
    );
  }
  if (scope.role !== "Admin" && scope.role !== "Teacher") {
    return (
      <Alert
        type="warning"
        message={
          scope.role
            ? "Social media management is available to admins and teachers only."
            : "Your account is not provisioned with a school role yet. Ask an admin to add you under Admin Settings, then sign in again."
        }
      />
    );
  }
  return <>{children({ isAdmin: scope.isAdmin, role: scope.role })}</>;
}
