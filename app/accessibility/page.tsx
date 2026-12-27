import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import AccessibilityContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/accessibility",
  "Accessibility · Academix",
  "Academix accessibility commitments and how to report a barrier.",
);

export default function AccessibilityPage() {
  return <AccessibilityContent />;
}
