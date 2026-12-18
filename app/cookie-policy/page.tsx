import type { Metadata } from "next";
import CookiePolicyContent from "./content";

export const metadata: Metadata = { title: "Cookie Policy · Academix" };

export default function CookiePolicyPage() {
  return <CookiePolicyContent />;
}
