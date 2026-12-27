import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import RefundPolicyContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/refund-policy",
  "Fees & Refunds · Academix",
  "Academix fees, billing and refund policy for schools.",
);

export default function RefundPolicyPage() {
  return <RefundPolicyContent />;
}
