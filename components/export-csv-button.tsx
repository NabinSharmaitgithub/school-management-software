"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui";
import { downloadCsv } from "@/lib/csv-export";

/** Small consistent Export CSV button; exports exactly the rows passed (current/filtered view). */
export function ExportCsvButton({
  filename,
  headers,
  rows,
  label = "Export CSV",
}: {
  filename: string;
  headers: readonly string[];
  rows: readonly (readonly unknown[])[];
  label?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => downloadCsv(filename, headers, rows)}
      title={`Download ${rows.length} row${rows.length === 1 ? "" : "s"} as CSV`}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );
}
