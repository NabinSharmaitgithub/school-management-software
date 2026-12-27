import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import PrivacyPolicyContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/privacy-policy",
  "Privacy Policy · Academix",
  "How Academix collects, uses and protects school, student and guardian data.",
);

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyContent />;
}
