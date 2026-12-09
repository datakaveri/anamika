import { describe, it, expect } from "bun:test";
import * as XLSX from "xlsx";
import { outputFormatOf, readOutputWorkbook } from "@/utils/outputPreview";

describe("readOutputWorkbook", () => {
	it("reads every sheet of an .xlsx output, cut to the preview size", async () => {
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			wb,
			XLSX.utils.json_to_sheet(Array.from({ length: 25 }, (_, i) => ({ id: `h${i}`, city: "Hisar" }))),
			"complaints"
		);
		XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ regno: "x1", status: "Closed" }]), "actions");
		const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" });
		const sheets = await readOutputWorkbook(new Blob([bytes]), 10);

		expect(sheets.map((s) => s.name)).toEqual(["complaints", "actions"]);
		expect(sheets[0].rows).toHaveLength(10);
		expect(sheets[0].rows[0]).toEqual({ id: "h0", city: "Hisar" });
		expect(sheets[1].rows).toEqual([{ regno: "x1", status: "Closed" }]);
	});
});

describe("outputFormatOf", () => {
	it("names the format from the returned file name", () => {
		expect(outputFormatOf("a_anonymised.xlsx")).toBe("excel");
		expect(outputFormatOf("a_anonymised.json")).toBe("json");
		expect(outputFormatOf("a_anonymised.csv")).toBe("csv");
		expect(outputFormatOf("folder_anonymised.tar")).toBe("archive");
		expect(outputFormatOf("scan.dcm")).toBe("other");
	});
});
