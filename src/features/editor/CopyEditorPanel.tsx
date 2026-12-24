import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
	type ChangeEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { estimateReadingTime } from "../../engine/readingTime";
import { debounce } from "../../services/debounce";
import {
	plainTextToTipTapDoc,
	readPlainTextFile,
	validateImportFile,
} from "../../services/fileImport";
import {
	TARGET_TONE_PROFILES,
	type TargetToneProfile,
} from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";

const STORE_SYNC_DEBOUNCE_MS = 80;

export function CopyEditorPanel() {
	const copyText = useAppStore((state) => state.copyText);
	const targetTone = useAppStore((state) => state.targetTone);
	const setTargetTone = useAppStore((state) => state.setTargetTone);
	const setCopyText = useAppStore((state) => state.setCopyText);

	const readingTime = useMemo(() => estimateReadingTime(copyText), [copyText]);

	const [isEmpty, setIsEmpty] = useState(true);
	const [isDraggingFile, setIsDraggingFile] = useState(false);
	const [dropError, setDropError] = useState<string | null>(null);

	const editorRef = useRef<Editor | null>(null);

	const debouncedSetCopyText = useMemo(
		() =>
			debounce(
				(nextText: string) => setCopyText(nextText),
				STORE_SYNC_DEBOUNCE_MS,
			),
		[setCopyText],
	);

	useEffect(() => {
		return () => {
			debouncedSetCopyText.cancel();
		};
	}, [debouncedSetCopyText]);

	const handleFileDropEvent = useCallback(
		(event: globalThis.DragEvent): boolean => {
			const files = event.dataTransfer?.files;
			if (!files || files.length === 0) {
				return false;
			}

			event.preventDefault();
			setIsDraggingFile(false);

			const file = files[0];
			if (!file) {
				return true;
			}

			const validation = validateImportFile(file);
			if (!validation.ok) {
				setDropError(validation.error);
				return true;
			}

			setDropError(null);

			void readPlainTextFile(file)
				.then((rawText) => {
					const activeEditor = editorRef.current;
					if (!activeEditor || activeEditor.isDestroyed) {
						return;
					}
					const doc = plainTextToTipTapDoc(rawText);
					activeEditor.commands.setContent(doc, { emitUpdate: true });
				})
				.catch(() => {
					setDropError("Unable to read the dropped file.");
				});

			return true;
		},
		[],
	);

	const editor = useEditor({
		extensions: [StarterKit],
		content: "",
		editorProps: {
			attributes: {
				role: "textbox",
				"aria-label": "Copy editor",
				"aria-multiline": "true",
				class:
					"w-full flex-1 px-5 py-4 text-base leading-relaxed text-ink focus:outline-none",
			},
			handleDOMEvents: {
				dragover: (_view, event) => {
					if (event.dataTransfer?.types?.includes("Files")) {
						event.preventDefault();
						setIsDraggingFile(true);
						return true;
					}
					return false;
				},
				dragleave: (view, event) => {
					if (!view.dom.contains(event.relatedTarget as Node | null)) {
						setIsDraggingFile(false);
					}
					return false;
				},
				drop: (_view, event) => handleFileDropEvent(event),
			},
			handleDrop: (_view, event) => handleFileDropEvent(event),
		},
		onUpdate: ({ editor: activeEditor }) => {
			const plainText = activeEditor.getText({ blockSeparator: "\n\n" });
			setIsEmpty(plainText.length === 0);
			setDropError(null);
			debouncedSetCopyText(plainText);
		},
	});

	editorRef.current = editor;

	const handleToneChange = (event: ChangeEvent<HTMLSelectElement>) => {
		setTargetTone(event.target.value as TargetToneProfile);
	};

	return (
		<section
			aria-label="Copy editor"
			className="flex min-h-0 flex-col border-b border-line-strong bg-editor lg:h-full lg:overflow-hidden lg:border-r lg:border-b-0"
		>
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle px-4 py-3 sm:px-5">
				<div
					data-testid="reading-time-slot"
					className="flex items-center gap-2 text-xs sm:text-sm"
				>
					<span className="font-medium text-ink-muted">Reading Time</span>
					<span
						data-testid="reading-time-value"
						title={`${readingTime.wordCount} ${readingTime.wordCount === 1 ? "word" : "words"}`}
						className="rounded-md border border-line bg-panel px-2 py-0.5 font-semibold text-ink"
					>
						{readingTime.display}
					</span>
				</div>

				<div className="flex items-center gap-2">
					<label
						htmlFor="target-tone-profile"
						className="text-xs font-medium text-ink-muted sm:text-sm"
					>
						Target Tone
					</label>
					<select
						id="target-tone-profile"
						aria-label="Target Tone Profile"
						value={targetTone}
						onChange={handleToneChange}
						className="rounded-lg border border-line-strong bg-panel px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:border-accent focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring sm:text-sm"
					>
						{TARGET_TONE_PROFILES.map((profile) => (
							<option key={profile} value={profile}>
								{profile}
							</option>
						))}
					</select>
				</div>
			</div>

			{dropError !== null ? (
				<div
					role="alert"
					className="flex shrink-0 items-center justify-between gap-3 border-b border-accent bg-accent-soft px-4 py-2 text-xs font-medium text-ink sm:px-5"
				>
					<span>{dropError}</span>
					<button
						type="button"
						onClick={() => setDropError(null)}
						className="rounded px-2 py-0.5 text-xs font-semibold text-ink underline decoration-accent underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
					>
						Dismiss
					</button>
				</div>
			) : null}

			<div
				data-testid="copy-editor-scroll-container"
				className={`tiptap-copy-editor relative flex h-[22rem] min-h-0 flex-col overflow-y-auto transition-colors lg:h-auto lg:flex-1 ${
					isDraggingFile
						? "bg-accent-soft ring-2 ring-inset ring-accent"
						: "bg-editor"
				}`}
			>
				{isEmpty ? (
					<p
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-5 top-4 text-base text-ink-muted"
					>
						Write or paste English or Turkish copy here, or drop a .txt / .md
						file (up to 500 KB)...
					</p>
				) : null}

				<EditorContent editor={editor} className="flex flex-1 flex-col" />
			</div>
		</section>
	);
}
