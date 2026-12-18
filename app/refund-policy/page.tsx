import type { Metadata } from "next";
import RefundPolicyContent from "./content";

export const metadata: Metadata = { title: "Fees & Refunds · Academix" };

export default function RefundPolicyPage() {
  return <RefundPolicyContent />;
}
