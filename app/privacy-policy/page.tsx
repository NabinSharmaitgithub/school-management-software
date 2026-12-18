import type { Metadata } from "next";
import PrivacyPolicyContent from "./content";

export const metadata: Metadata = { title: "Privacy Policy · Academix" };

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyContent />;
}
