import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import TermsOfServiceContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/terms-of-service",
  "Terms of Service · Academix",
  "The terms that govern use of the Academix school management platform.",
);

export default function TermsOfServicePage() {
  return <TermsOfServiceContent />;
}
