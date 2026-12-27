import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/seo";
import DataDeletionContent from "./content";

export const metadata: Metadata = publicPageMetadata(
  "/data-deletion",
  "Data Deletion & Rights Requests · Academix",
  "Request deletion of your Academix data or exercise your data rights.",
);

export default function DataDeletionPage() {
  return <DataDeletionContent />;
}
