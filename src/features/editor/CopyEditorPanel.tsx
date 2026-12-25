import type { Editor, JSONContent } from "@tiptap/core";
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
import { detectLanguage } from "../../engine/textHelpers";
import { debounce } from "../../services/debounce";
import { EDITOR_PERSIST_DEBOUNCE_MS } from "../../services/editorStorage";
import {
	type FileValidationErrorCode,
	plainTextToTipTapDoc,
	readPlainTextFile,
	validateImportFile,
} from "../../services/fileImport";
import {
	formatDetectedLanguageTooltip,
	formatDropError,
	formatReadingTimeDisplay,
	formatWordCountTooltip,
	getUiTranslations,
} from "../../services/i18n";
import {
	TARGET_TONE_PROFILES,
	type TargetToneProfile,
} from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";

export function CopyEditorPanel() {
	const copyText = useAppStore((state) => state.copyText);
	const targetTone = useAppStore((state) => state.targetTone);
	const setTargetTone = useAppStore((state) => state.setTargetTone);
	const setCopyContent = useAppStore((state) => state.setCopyContent);
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const t = getUiTranslations(uiLanguage);

	const initialEditorContent = useMemo<JSONContent | string>(() => {
		const { copyDoc, copyText: initialText } = useAppStore.getState();
		if (copyDoc !== null) {
			return copyDoc;
		}
		if (initialText.length > 0) {
			return plainTextToTipTapDoc(initialText);
		}
		return "";
	}, []);

	const readingTime = useMemo(() => estimateReadingTime(copyText), [copyText]);
	const hasCopy = copyText.trim().length > 0;
	const detectedLanguage = useMemo(
		() => (hasCopy ? detectLanguage(copyText) : null),
		[copyText, hasCopy],
	);
	const languageDisplay =
		detectedLanguage === null
			? "—"
			: t.editor.detectedLanguages[detectedLanguage];

	const [isEmpty, setIsEmpty] = useState(
		() =>
			useAppStore.getState().copyText.length === 0 &&
			useAppStore.getState().copyDoc === null,
	);
	const [isDraggingFile, setIsDraggingFile] = useState(false);
	const [dropErrorCode, setDropErrorCode] = useState<
		FileValidationErrorCode | "read-failed" | null
	>(null);

	const editorRef = useRef<Editor | null>(null);

	const debouncedSetCopyContent = useMemo(
		() =>
			debounce(
				(nextText: string, nextDoc: JSONContent) =>
					setCopyContent(nextText, nextDoc),
				EDITOR_PERSIST_DEBOUNCE_MS,
			),
		[setCopyContent],
	);

	useEffect(() => {
		const handlePageHide = () => {
			debouncedSetCopyContent.flush();
		};
		window.addEventListener("pagehide", handlePageHide);
		return () => {
			window.removeEventListener("pagehide", handlePageHide);
			debouncedSetCopyContent.cancel();
		};
	}, [debouncedSetCopyContent]);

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
				setDropErrorCode(validation.code);
				return true;
			}

			setDropErrorCode(null);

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
					setDropErrorCode("read-failed");
				});

			return true;
		},
		[],
	);

	const editor = useEditor({
		extensions: [StarterKit],
		content: initialEditorContent,
		editorProps: {
			attributes: {
				role: "textbox",
				"aria-label": t.editor.ariaLabel,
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
		onCreate: ({ editor: createdEditor }) => {
			const plainText = createdEditor.getText({ blockSeparator: "\n\n" });
			setIsEmpty(plainText.length === 0);
			if (
				plainText.length > 0 &&
				useAppStore.getState().copyText.length === 0
			) {
				setCopyContent(plainText, createdEditor.getJSON());
			}
		},
		onUpdate: ({ editor: activeEditor }) => {
			const plainText = activeEditor.getText({ blockSeparator: "\n\n" });
			setIsEmpty(plainText.length === 0);
			setDropErrorCode(null);
			debouncedSetCopyContent(plainText, activeEditor.getJSON());
		},
	});

	editorRef.current = editor;

	useEffect(() => {
		if (editor && !editor.isDestroyed) {
			editor.view.dom.setAttribute("aria-label", t.editor.ariaLabel);
		}
	}, [editor, t.editor.ariaLabel]);

	const handleToneChange = (event: ChangeEvent<HTMLSelectElement>) => {
		setTargetTone(event.target.value as TargetToneProfile);
	};

	const dropError =
		dropErrorCode !== null ? formatDropError(dropErrorCode, uiLanguage) : null;

	return (
		<section
			aria-label={t.editor.ariaLabel}
			className="flex min-h-0 flex-col border-b border-line-strong bg-editor lg:h-full lg:overflow-hidden lg:border-r lg:border-b-0"
		>
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle px-4 py-3 sm:px-5">
				<div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
					<div
						data-testid="reading-time-slot"
						className="flex items-center gap-2"
					>
						<span className="font-medium text-ink-muted">
							{t.editor.readingTimeLabel}
						</span>
						<span
							data-testid="reading-time-value"
							title={formatWordCountTooltip(readingTime.wordCount, uiLanguage)}
							className="rounded-md border border-line bg-panel px-2 py-0.5 font-semibold text-ink"
						>
							{formatReadingTimeDisplay(readingTime, uiLanguage)}
						</span>
					</div>

					<div
						data-testid="language-detection-slot"
						className="flex items-center gap-2"
					>
						<span className="font-medium text-ink-muted">
							{t.editor.languageLabel}
						</span>
						<span
							data-testid="language-detection-value"
							title={formatDetectedLanguageTooltip(
								detectedLanguage,
								uiLanguage,
							)}
							className="rounded-md border border-line bg-panel px-2 py-0.5 font-semibold text-ink"
						>
							{languageDisplay}
						</span>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<label
						htmlFor="target-tone-profile"
						className="text-xs font-medium text-ink-muted sm:text-sm"
					>
						{t.editor.targetToneLabel}
					</label>
					<select
						id="target-tone-profile"
						aria-label={t.editor.targetToneAriaLabel}
						value={targetTone}
						onChange={handleToneChange}
						className="rounded-lg border border-line-strong bg-panel px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:border-accent focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring sm:text-sm"
					>
						{TARGET_TONE_PROFILES.map((profile) => (
							<option key={profile} value={profile}>
								{t.toneProfiles[profile]}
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
						onClick={() => setDropErrorCode(null)}
						className="rounded px-2 py-0.5 text-xs font-semibold text-ink underline decoration-accent underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
					>
						{t.editor.dismissButton}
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
						{t.editor.placeholder}
					</p>
				) : null}

				<EditorContent editor={editor} className="flex flex-1 flex-col" />
			</div>
		</section>
	);
}
