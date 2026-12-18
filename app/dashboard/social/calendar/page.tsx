"use client";

/** Month calendar of scheduled/published social posts, plus an agenda list. */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Alert, Button, Card, EmptyState } from "@/components/ui";
import {
  PlatformPills,
  PostStatusPill,
  SocialGate,
  SocialHeader,
  formatDateTime,
} from "@/components/social/social-ui";
import { listPosts } from "@/components/social/social-client";
import type { SocialPost } from "@/lib/social";
import { cn } from "@/lib/cn";

export default function SocialCalendarPage() {
  return (
    <SocialGate>
      {({ isAdmin }) => <Calendar isAdmin={isAdmin} />}
    </SocialGate>
  );
}

function postDate(post: SocialPost): Date | null {
  const iso =
    post.status === "scheduled"
      ? post.scheduled_at
      : post.published_at ?? post.scheduled_at ?? post.created_at;
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d : null;
}

function Calendar({ isAdmin }: { isAdmin: boolean }) {
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  useEffect(() => {
    listPosts(isAdmin)
      .then(setPosts)
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load posts.")
      );
  }, [isAdmin]);

  const dated = useMemo(
    () =>
      posts
        .map((post) => ({ post, date: postDate(post) }))
        .filter((x): x is { post: SocialPost; date: Date } => x.date !== null)
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
    [posts]
  );

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const today = new Date();

  const byDay = useMemo(() => {
    const map = new Map<number, SocialPost[]>();
    for (const { post, date } of dated) {
      if (date.getFullYear() === year && date.getMonth() === month) {
        const day = date.getDate();
        map.set(day, [...(map.get(day) ?? []), post]);
      }
    }
    return map;
  }, [dated, year, month]);

  const upcoming = dated.filter(
    ({ post }) => post.status === "scheduled" || post.status === "approved"
  );

  return (
    <div className="space-y-6">
      <SocialHeader
        title="Social Calendar"
        description="Scheduled posts are published by a daily cron run, so a post can go out up to a day after its chosen time. Published posts show on their publish date."
      />
      {error && <Alert type="error" message={error} />}

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold tracking-tight text-on-surface">
            {cursor.toLocaleString([], { month: "long", year: "numeric" })}
          </h2>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label="Previous month"
              onClick={() => setCursor(new Date(year, month - 1, 1))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setCursor(new Date(today.getFullYear(), today.getMonth(), 1))
              }
            >
              Today
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Next month"
              onClick={() => setCursor(new Date(year, month + 1, 1))}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div
          className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted"
          aria-hidden="true"
        >
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, i) => {
            const dayPosts = day ? byDay.get(day) ?? [] : [];
            const isToday =
              day !== null &&
              year === today.getFullYear() &&
              month === today.getMonth() &&
              day === today.getDate();
            return (
              <div
                key={i}
                className={cn(
                  "min-h-20 rounded-md border p-1.5 text-left align-top",
                  day === null
                    ? "border-transparent"
                    : "border-border bg-surface",
                  isToday && "ring-2 ring-primary/50"
                )}
              >
                {day !== null && (
                  <>
                    <span
                      className={cn(
                        "text-xs font-semibold",
                        isToday ? "text-primary" : "text-muted"
                      )}
                    >
                      {day}
                    </span>
                    <ul className="mt-1 space-y-1">
                      {dayPosts.slice(0, 3).map((post) => (
                        <li
                          key={post.id}
                          title={`${post.status}: ${post.text}`}
                          className={cn(
                            "truncate rounded px-1.5 py-0.5 text-[11px] font-medium",
                            post.status === "published"
                              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                              : post.status === "scheduled"
                                ? "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200"
                                : post.status === "failed" || post.status === "partial"
                                  ? "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200"
                                  : "bg-surface-muted text-on-surface-v2"
                          )}
                        >
                          {post.title || post.text.slice(0, 40)}
                        </li>
                      ))}
                      {dayPosts.length > 3 && (
                        <li className="text-[11px] text-muted">
                          +{dayPosts.length - 3} more
                        </li>
                      )}
                    </ul>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <section aria-label="Upcoming posts" className="space-y-3">
        <h2 className="text-lg font-semibold text-on-surface">Upcoming</h2>
        {upcoming.length === 0 ? (
          <EmptyState
            title="Nothing scheduled"
            description="Approved and scheduled posts will appear here."
          />
        ) : (
          <ul className="space-y-3">
            {upcoming.map(({ post, date }) => (
              <li key={post.id}>
                <Card className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-40">
                    <p className="font-medium text-on-surface">
                      {post.title || post.text.slice(0, 80)}
                    </p>
                    <p className="text-xs text-muted">
                      {post.status === "scheduled"
                        ? `Scheduled for ${formatDateTime(post.scheduled_at)} (daily cron — may publish up to a day later)`
                        : `Approved · created ${formatDateTime(post.created_at)}`}
                    </p>
                  </div>
                  <PostStatusPill status={post.status} />
                  <PlatformPills platforms={post.platforms} />
                  <span className="sr-only">{date.toDateString()}</span>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
