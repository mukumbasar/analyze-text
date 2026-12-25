import { getUiTranslations } from "../../services/i18n";
import { useAppStore } from "../../store/useAppStore";

export function Footer() {
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const t = getUiTranslations(uiLanguage);

	return (
		<footer className="mt-auto w-full shrink-0 border-t border-line-strong bg-header px-4 py-3 sm:px-6">
			<div className="mx-auto flex w-full max-w-[1600px] items-center justify-center text-center">
				<p className="text-xs leading-relaxed text-ink-secondary">
					<span className="font-semibold text-ink">
						{t.footer.disclaimerLabel}
					</span>{" "}
					{t.footer.disclaimerBody}
				</p>
			</div>
		</footer>
	);
}
