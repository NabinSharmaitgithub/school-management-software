import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import CookiePolicyContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/cookie-policy",
  "Cookie Policy · Academix",
  "The cookies and browser storage Academix uses, and why.",
);

export default function CookiePolicyPage() {
  return <CookiePolicyContent />;
}
