import type { Metadata } from "next";
import TermsOfServiceContent from "./content";

export const metadata: Metadata = { title: "Terms of Service · Academix" };

export default function TermsOfServicePage() {
  return <TermsOfServiceContent />;
}
