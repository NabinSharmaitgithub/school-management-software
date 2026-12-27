import type { Metadata } from "next";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { DashboardShell } from "@/components/dashboard/shell";

export const metadata: Metadata = { robots: PRIVATE_ROBOTS };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
