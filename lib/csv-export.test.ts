import { describe, expect, it } from "vitest";
import { analyticsCsv, buildCsv, csvFilename, invoiceCsv, marksCsv, studentCsv } from "./csv-export";

describe("csv export builders", () => {
  it("always includes headers, even with zero rows", () => {
    expect(buildCsv(["A", "B"], [])).toBe("A,B\r\n");
  });
  it("escapes commas and formula injection", () => {
    expect(buildCsv(["Name"], [["=cmd"], ["a,b"]])).toContain("'=cmd");
    expect(buildCsv(["Name"], [["a,b"]])).toContain('"a,b"');
  });
  it("sanitises filenames", () => {
    expect(csvFilename("Students 2083/84")).toBe("students-2083-84.csv");
  });
  it("student rows use class resolver", () => {
    const { headers, rows } = studentCsv([{ id: "stu_01", name: "Aarav Sharma", roll_number: "1" }], () => "Class 10 A");
    expect(headers[0]).toBe("Student ID");
    expect(rows[0]).toContain("Class 10 A");
  });
  it("invoice balance never negative", () => {
    const { rows } = invoiceCsv([{ payable: 100, paid: 150 }]);
    expect(rows[0][10]).toBe(0);
  });
  it("marks percentage includes practical", () => {
    const { rows } = marksCsv([{ marks: 60, max_marks: 75, has_practical: true, practical_marks: 20, max_practical_marks: 25 }]);
    expect(rows[0][8]).toBe("80.0%");
  });
  it("analytics summary rows", () => {
    const { rows } = analyticsCsv([["Students", 20]], [{ grade: "A+", count: 3 }]);
    expect(rows).toEqual([["Students", 20], ["Grade A+", 3]]);
  });
});
