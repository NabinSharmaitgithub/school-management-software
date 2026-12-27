import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import ChildrenPrivacyContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/children-privacy",
  "Children's Privacy & Data Rights · Academix",
  "How Academix protects children's data and the rights of students and guardians.",
);

export default function ChildrenPrivacyPage() {
  return <ChildrenPrivacyContent />;
}
