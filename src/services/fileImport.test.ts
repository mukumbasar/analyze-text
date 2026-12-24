import { describe, expect, it } from "vitest";
import {
	MAX_IMPORT_FILE_SIZE_BYTES,
	plainTextToTipTapDoc,
	validateImportFile,
} from "./fileImport";

describe("validateImportFile", () => {
	it("accepts .txt and .md files within the 500 KB limit", () => {
		expect(validateImportFile({ name: "draft.txt", size: 1024 })).toEqual({
			ok: true,
		});
		expect(
			validateImportFile({
				name: "CAMPAIGN.MD",
				size: MAX_IMPORT_FILE_SIZE_BYTES,
			}),
		).toEqual({ ok: true });
	});

	it("rejects unsupported file extensions", () => {
		const htmlResult = validateImportFile({ name: "page.html", size: 256 });
		expect(htmlResult.ok).toBe(false);

		const pdfResult = validateImportFile({ name: "brief.pdf", size: 256 });
		expect(pdfResult.ok).toBe(false);

		const noExtResult = validateImportFile({ name: "README", size: 256 });
		expect(noExtResult.ok).toBe(false);
	});

	it("rejects files exceeding 500 KB", () => {
		const result = validateImportFile({
			name: "huge.txt",
			size: MAX_IMPORT_FILE_SIZE_BYTES + 1,
		});
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error).toContain("500 KB");
		}
	});
});

describe("plainTextToTipTapDoc", () => {
	it("returns a single empty paragraph for empty text", () => {
		expect(plainTextToTipTapDoc("")).toEqual({
			type: "doc",
			content: [{ type: "paragraph" }],
		});
	});

	it("preserves paragraphs, CRLF line breaks, and keeps raw HTML as literal text", () => {
		const doc = plainTextToTipTapDoc(
			"First line\r\nSecond line\r\n\r\n<script>alert(1)</script> <b>bold</b>",
		);

		expect(doc).toEqual({
			type: "doc",
			content: [
				{
					type: "paragraph",
					content: [
						{ type: "text", text: "First line" },
						{ type: "hardBreak" },
						{ type: "text", text: "Second line" },
					],
				},
				{
					type: "paragraph",
					content: [
						{
							type: "text",
							text: "<script>alert(1)</script> <b>bold</b>",
						},
					],
				},
			],
		});
	});
});
