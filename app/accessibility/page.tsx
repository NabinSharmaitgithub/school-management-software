import type { Metadata } from "next";
import AccessibilityContent from "./content";

export const metadata: Metadata = { title: "Accessibility · Academix" };

export default function AccessibilityPage() {
  return <AccessibilityContent />;
}
