import type { JSONContent } from "@tiptap/core";

export const MAX_IMPORT_FILE_SIZE_BYTES = 500 * 1024;
export const ALLOWED_IMPORT_EXTENSIONS = [".txt", ".md"] as const;

export type FileValidationErrorCode = "unsupported-type" | "file-too-large";

export type FileValidationResult =
	| { ok: true }
	| { ok: false; code: FileValidationErrorCode; error: string };

export function validateImportFile(
	file: Pick<File, "name" | "size">,
): FileValidationResult {
	const normalizedName = file.name.trim().toLowerCase();
	const hasAllowedExtension = ALLOWED_IMPORT_EXTENSIONS.some((ext) =>
		normalizedName.endsWith(ext),
	);

	if (!hasAllowedExtension) {
		return {
			ok: false,
			code: "unsupported-type",
			error: "Unsupported file type. Please drop a .txt or .md file.",
		};
	}

	if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
		return {
			ok: false,
			code: "file-too-large",
			error: "File exceeds the 500 KB limit. Please choose a smaller file.",
		};
	}

	return { ok: true };
}

export async function readPlainTextFile(file: File): Promise<string> {
	if (typeof file.text === "function") {
		return file.text();
	}

	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			resolve(typeof reader.result === "string" ? reader.result : "");
		};
		reader.onerror = () => {
			reject(new Error("Could not read dropped file."));
		};
		reader.readAsText(file);
	});
}

/**
 * Converts raw plain text into a TipTap/ProseMirror JSON document.
 * Using explicit `text` nodes ensures raw HTML tags are never parsed.
 */
export function plainTextToTipTapDoc(rawText: string): JSONContent {
	const normalized = rawText.replace(/\r\n?/g, "\n");

	if (normalized.length === 0) {
		return {
			type: "doc",
			content: [{ type: "paragraph" }],
		};
	}

	const blocks = normalized.split("\n\n");
	const paragraphs: JSONContent[] = blocks.map((block) => {
		if (block.length === 0) {
			return { type: "paragraph" };
		}

		const lines = block.split("\n");
		const inlineNodes: JSONContent[] = [];

		lines.forEach((line, index) => {
			if (line.length > 0) {
				inlineNodes.push({ type: "text", text: line });
			}
			if (index < lines.length - 1) {
				inlineNodes.push({ type: "hardBreak" });
			}
		});

		return inlineNodes.length > 0
			? { type: "paragraph", content: inlineNodes }
			: { type: "paragraph" };
	});

	return {
		type: "doc",
		content: paragraphs,
	};
}
