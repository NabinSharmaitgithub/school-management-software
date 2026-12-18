"use client";

/**
 * Social analytics with honest states: metrics appear only when a platform
 * actually returned them. Unsupported / not-connected / not-configured are
 * shown as such — never as zeros.
 */
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert, Button, Card, StatusPill } from "@/components/ui";
import { SocialGate, SocialHeader, formatDateTime } from "@/components/social/social-ui";
import { fetchAnalytics, type SocialAnalytics } from "@/components/social/social-client";
import { PLATFORMS } from "@/lib/social";

const STATUS_LABEL: Record<SocialAnalytics["status"], string> = {
  ok: "live data",
  not_configured: "not configured",
  not_connected: "not connected",
  token_expired: "token expired — reconnect",
  unsupported: "not available via API",
  error: "fetch failed",
};

const METRIC_LABELS: [keyof NonNullable<SocialAnalytics["metrics"]>, string][] = [
  ["followers", "Followers"],
  ["reach", "Reach (latest day)"],
  ["impressions", "Impressions (latest day)"],
  ["engagements", "Engagements (latest day)"],
  ["views", "Views"],
  ["posts", "Posts"],
];

export default function SocialAnalyticsPage() {
  return (
    <SocialGate>
      {({ isAdmin }) =>
        isAdmin ? (
          <Analytics />
        ) : (
          <div className="space-y-6">
            <SocialHeader
              title="Social Analytics"
              description="Account analytics are visible to admins."
            />
            <Alert
              type="warning"
              message="Analytics are admin-only. Ask an admin for the latest numbers."
            />
          </div>
        )
      }
    </SocialGate>
  );
}

function Analytics() {
  const [data, setData] = useState<SocialAnalytics[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await fetchAnalytics());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load analytics.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <SocialHeader
        title="Social Analytics"
        description="Live numbers only where the platform API provides them; everything else says so plainly."
        actions={
          <Button variant="ghost" loading={busy} onClick={load}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />
      {error && (
        <div className="space-y-2">
          <Alert type="error" message={error} />
          {!data && (
            <Button size="sm" variant="ghost" loading={busy} onClick={load}>
              Retry
            </Button>
          )}
        </div>
      )}
      {!data && !error ? (
        <p role="status" className="text-sm text-muted">Loading analytics…</p>
      ) : !data ? null : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((entry) => (
            <Card key={entry.platform} className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-on-surface">
                  {PLATFORMS[entry.platform].label}
                </h2>
                <StatusPill
                  tone={
                    entry.status === "ok"
                      ? "success"
                      : entry.status === "error" || entry.status === "token_expired"
                        ? "error"
                        : "neutral"
                  }
                  dot={entry.status === "ok"}
                >
                  {STATUS_LABEL[entry.status]}
                </StatusPill>
              </div>
              {entry.status === "ok" && entry.metrics ? (
                <>
                  <dl className="grid grid-cols-2 gap-3">
                    {METRIC_LABELS.filter(
                      ([key]) => typeof entry.metrics?.[key] === "number"
                    ).map(([key, label]) => (
                      <div key={key}>
                        <dt className="text-xs text-muted">{label}</dt>
                        <dd className="text-xl font-bold text-on-surface">
                          {entry.metrics![key]!.toLocaleString()}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {METRIC_LABELS.every(
                    ([key]) => typeof entry.metrics?.[key] !== "number"
                  ) && (
                    <p className="text-sm text-muted">
                      The platform returned no metrics for this account yet.
                    </p>
                  )}
                  {entry.fetched_at && (
                    <p className="text-xs text-muted">
                      Fetched {formatDateTime(entry.fetched_at)}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted">
                  {entry.error ??
                    (entry.status === "not_connected"
                      ? "Connect this account on the Accounts tab to see analytics."
                      : entry.status === "not_configured"
                        ? "Server configuration is incomplete; see SOCIAL.md."
                        : entry.status === "token_expired"
                          ? "The stored token has expired. Reconnect this account on the Accounts tab."
                          : "No analytics are available for this platform here.")}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
