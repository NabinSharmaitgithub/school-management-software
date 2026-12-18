import type { Metadata } from "next";
import ContactContent from "./content";

export const metadata: Metadata = { title: "Contact & Grievances · Academix" };

export default function ContactPage() {
  return <ContactContent />;
}
