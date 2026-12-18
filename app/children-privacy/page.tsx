import type { Metadata } from "next";
import ChildrenPrivacyContent from "./content";

export const metadata: Metadata = {
  title: "Children's Privacy & Data Rights · Academix",
};

export default function ChildrenPrivacyPage() {
  return <ChildrenPrivacyContent />;
}
