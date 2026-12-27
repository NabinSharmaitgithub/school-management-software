import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import ContactContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/contact",
  "Contact & Grievances · Academix",
  "Contact Academix or raise a grievance about the school management platform.",
);

export default function ContactPage() {
  return <ContactContent />;
}
