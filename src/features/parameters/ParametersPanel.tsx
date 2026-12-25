import { useMemo } from "react";
import { AUTHORITY_METRIC_ID, analyzeAuthority } from "../../engine/authority";
import { BENEFIT_VS_SPEC_METRIC_ID } from "../../engine/benefitVsSpec";
import { analyzeEgoRatio, EGO_METRIC_ID } from "../../engine/egoRatio";
import { OPENING_HOOK_METRIC_ID } from "../../engine/openingHook";
import {
	analyzePassiveVoice,
	PASSIVE_VOICE_METRIC_ID,
} from "../../engine/passiveVoice";
import {
	analyzeSensoryConcrete,
	SENSORY_CONCRETE_METRIC_ID,
} from "../../engine/sensoryConcrete";
import {
	analyzeSpamDeterministic,
	combineSpamSignals,
	SPAM_METRIC_ID,
} from "../../engine/spam";
import { detectLanguage } from "../../engine/textHelpers";
import { evaluateToneAlignment } from "../../engine/toneAlignment";
import {
	type CopyMetricId,
	formatAuthorityStat,
	formatBenefitVsSpecStat,
	formatDetectedToneVoice,
	formatEgoStat,
	formatOpeningHookStatLocalized,
	formatPassiveStat,
	formatSensoryStat,
	formatSpamStat,
	formatToneAlignmentVerdict,
	formatToneDriver,
	formatToneProfilePercent,
	getUiTranslations,
} from "../../services/i18n";
import { TARGET_TONE_PROFILES } from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";

interface CopyMetricDescriptor {
	readonly id: CopyMetricId;
	readonly label: string;
}

export const COPY_METRICS: readonly CopyMetricDescriptor[] = [
	{ id: "ego-ratio", label: "Ego Ratio" },
	{ id: "authority", label: "Authority" },
	{ id: "passive-voice", label: "Passive Voice" },
	{ id: "sensory-concrete", label: "Sensory & Concrete" },
	{ id: "spam", label: "Spam" },
	{ id: "benefit-vs-spec", label: "Benefit vs. Spec" },
	{ id: "opening-hook", label: "Opening Hook" },
] as const;

export function ParametersPanel() {
	const copyText = useAppStore((state) => state.copyText);
	const targetTone = useAppStore((state) => state.targetTone);
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const spamResult = useAppStore((state) => state.spamResult);
	const spamAnalyzedText = useAppStore((state) => state.spamAnalyzedText);
	const isAnalyzingSpam = useAppStore((state) => state.isAnalyzingSpam);
	const benefitVsSpecResult = useAppStore((state) => state.benefitVsSpecResult);
	const benefitVsSpecAnalyzedText = useAppStore(
		(state) => state.benefitVsSpecAnalyzedText,
	);
	const isAnalyzingBenefitVsSpec = useAppStore(
		(state) => state.isAnalyzingBenefitVsSpec,
	);
	const openingHookResult = useAppStore((state) => state.openingHookResult);
	const openingHookAnalyzedText = useAppStore(
		(state) => state.openingHookAnalyzedText,
	);
	const isAnalyzingOpeningHook = useAppStore(
		(state) => state.isAnalyzingOpeningHook,
	);
	const toneVoiceResult = useAppStore((state) => state.toneVoiceResult);
	const toneVoiceAnalyzedText = useAppStore(
		(state) => state.toneVoiceAnalyzedText,
	);
	const isAnalyzingToneVoice = useAppStore(
		(state) => state.isAnalyzingToneVoice,
	);

	const t = getUiTranslations(uiLanguage);
	const hasCopy = copyText.trim().length > 0;
	const detectedLanguage = useMemo(
		() => (hasCopy ? detectLanguage(copyText) : undefined),
		[copyText, hasCopy],
	);
	const egoRatio = useMemo(
		() => (hasCopy ? analyzeEgoRatio(copyText, detectedLanguage) : null),
		[copyText, detectedLanguage, hasCopy],
	);
	const authority = useMemo(
		() => (hasCopy ? analyzeAuthority(copyText, detectedLanguage) : null),
		[copyText, detectedLanguage, hasCopy],
	);
	const passiveVoice = useMemo(
		() => (hasCopy ? analyzePassiveVoice(copyText, detectedLanguage) : null),
		[copyText, detectedLanguage, hasCopy],
	);
	const sensoryConcrete = useMemo(
		() => (hasCopy ? analyzeSensoryConcrete(copyText, detectedLanguage) : null),
		[copyText, detectedLanguage, hasCopy],
	);
	const deterministicSpam = useMemo(
		() =>
			hasCopy
				? combineSpamSignals(
						analyzeSpamDeterministic(copyText, detectedLanguage),
						null,
					)
				: null,
		[copyText, detectedLanguage, hasCopy],
	);
	const hasFreshSpamMl =
		hasCopy && spamResult !== null && spamAnalyzedText === copyText;
	const activeSpam = hasFreshSpamMl ? spamResult : deterministicSpam;
	const hasFreshBvsMl =
		hasCopy &&
		benefitVsSpecResult !== null &&
		benefitVsSpecAnalyzedText === copyText;
	const hasFreshOpeningHookMl =
		hasCopy &&
		openingHookResult !== null &&
		openingHookAnalyzedText === copyText;
	const hasFreshToneVoiceMl =
		hasCopy && toneVoiceResult !== null && toneVoiceAnalyzedText === copyText;
	const isAnalyzingTone =
		hasCopy &&
		(isAnalyzingSpam ||
			isAnalyzingBenefitVsSpec ||
			isAnalyzingOpeningHook ||
			isAnalyzingToneVoice);

	const toneAlignment = useMemo(() => {
		if (
			!hasCopy ||
			!hasFreshSpamMl ||
			!hasFreshBvsMl ||
			!hasFreshOpeningHookMl ||
			!hasFreshToneVoiceMl ||
			egoRatio === null ||
			authority === null ||
			passiveVoice === null ||
			sensoryConcrete === null ||
			spamResult === null ||
			benefitVsSpecResult === null ||
			openingHookResult === null ||
			toneVoiceResult === null
		) {
			return null;
		}
		return evaluateToneAlignment(targetTone, toneVoiceResult, {
			egoRatio: egoRatio.verdict,
			authority: authority.verdict,
			passiveVoice: passiveVoice.verdict,
			sensoryConcrete: sensoryConcrete.verdict,
			spam: spamResult.verdict,
			benefitVsSpec: benefitVsSpecResult.verdict,
			openingHook: openingHookResult.verdict,
		});
	}, [
		hasCopy,
		hasFreshSpamMl,
		hasFreshBvsMl,
		hasFreshOpeningHookMl,
		hasFreshToneVoiceMl,
		egoRatio,
		authority,
		passiveVoice,
		sensoryConcrete,
		spamResult,
		benefitVsSpecResult,
		openingHookResult,
		toneVoiceResult,
		targetTone,
	]);

	return (
		<section
			aria-label={t.parameters.sectionAriaLabel}
			className="flex min-h-0 flex-col justify-between gap-5 bg-page p-4 sm:p-5 lg:h-full lg:overflow-y-auto"
		>
			<div className="flex flex-col gap-3">
				<div className="flex items-center justify-between">
					<h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
						{t.parameters.heading}
					</h2>
					<span className="text-xs text-ink-muted">
						{t.parameters.countLabel}
					</span>
				</div>

				<div
					data-testid="metrics-grid"
					className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2"
				>
					{COPY_METRICS.map((metric) => {
						let verdict = "—";
						let stat = t.parameters.awaitingAnalysis;
						let highlightAttention = false;

						if (metric.id === EGO_METRIC_ID && egoRatio !== null) {
							verdict = t.verdicts.ego[egoRatio.verdict];
							stat = formatEgoStat(egoRatio, uiLanguage);
							highlightAttention =
								egoRatio.verdict === "I-heavy" ||
								egoRatio.verdict === "We-heavy";
						} else if (
							metric.id === AUTHORITY_METRIC_ID &&
							authority !== null
						) {
							verdict = t.verdicts.authority[authority.verdict];
							stat = formatAuthorityStat(authority, uiLanguage);
							highlightAttention = authority.verdict === "Weak";
						} else if (
							metric.id === PASSIVE_VOICE_METRIC_ID &&
							passiveVoice !== null
						) {
							verdict = t.verdicts.passive[passiveVoice.verdict];
							stat = formatPassiveStat(passiveVoice, uiLanguage);
							highlightAttention = passiveVoice.verdict === "Passive-heavy";
						} else if (
							metric.id === SENSORY_CONCRETE_METRIC_ID &&
							sensoryConcrete !== null
						) {
							verdict = t.verdicts.sensory[sensoryConcrete.verdict];
							stat = formatSensoryStat(sensoryConcrete, uiLanguage);
							highlightAttention = sensoryConcrete.verdict === "Too abstract";
						} else if (metric.id === SPAM_METRIC_ID && activeSpam !== null) {
							verdict = t.verdicts.spam[activeSpam.verdict];
							stat =
								!hasFreshSpamMl && isAnalyzingSpam
									? t.parameters.analyzing
									: formatSpamStat(activeSpam, uiLanguage);
							highlightAttention = activeSpam.verdict === "Spam risk";
						} else if (metric.id === BENEFIT_VS_SPEC_METRIC_ID && hasCopy) {
							if (hasFreshBvsMl && benefitVsSpecResult !== null) {
								verdict = t.verdicts.benefitVsSpec[benefitVsSpecResult.verdict];
								stat = formatBenefitVsSpecStat(benefitVsSpecResult, uiLanguage);
								highlightAttention =
									benefitVsSpecResult.verdict === "Spec-heavy";
							} else {
								verdict = "—";
								stat = isAnalyzingBenefitVsSpec
									? t.parameters.analyzing
									: t.parameters.awaitingAnalysis;
							}
						} else if (metric.id === OPENING_HOOK_METRIC_ID && hasCopy) {
							if (hasFreshOpeningHookMl && openingHookResult !== null) {
								verdict = t.verdicts.openingHook[openingHookResult.verdict];
								stat = formatOpeningHookStatLocalized(
									openingHookResult,
									uiLanguage,
								);
								highlightAttention = openingHookResult.verdict === "Flat intro";
							} else {
								verdict = "—";
								stat = isAnalyzingOpeningHook
									? t.parameters.analyzing
									: t.parameters.awaitingAnalysis;
							}
						}

						return (
							<article
								key={metric.id}
								data-testid={`metric-card-${metric.id}`}
								className={`flex min-h-[5.5rem] flex-col justify-between rounded-lg border bg-panel p-3.5 ${
									highlightAttention ? "border-accent" : "border-line"
								}`}
							>
								<div className="flex items-center justify-between gap-2">
									<h3 className="text-xs font-semibold tracking-wide text-ink-secondary">
										{t.parameters.metricLabels[metric.id]}
									</h3>
									{highlightAttention ? (
										<span
											aria-hidden="true"
											className="inline-block h-2 w-2 rounded-full bg-accent"
										/>
									) : null}
								</div>
								<div className="mt-2 flex flex-col">
									<p className="text-base font-bold text-ink">{verdict}</p>
									<p className="text-xs text-ink-muted">{stat}</p>
								</div>
							</article>
						);
					})}
				</div>
			</div>

			<section
				aria-label={t.parameters.toneSectionAriaLabel}
				data-testid="tone-alignment-panel"
				className="mt-auto w-full rounded-xl border-2 border-line-tone bg-tone p-4 sm:p-5"
			>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
						/>
						<h2 className="text-sm font-bold tracking-wide text-brand uppercase">
							{t.parameters.toneHeading}
						</h2>
					</div>

					<span
						data-testid="tone-target-badge"
						className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-badge px-3 py-1 text-xs font-semibold text-on-badge"
					>
						<span
							aria-hidden="true"
							className="inline-block h-1.5 w-1.5 rounded-full bg-accent"
						/>
						{t.parameters.targetPrefix}: {t.toneProfiles[targetTone]}
					</span>
				</div>

				<div className="mt-3 flex flex-col gap-1">
					{toneAlignment !== null ? (
						<>
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<p
									data-testid="tone-alignment-verdict"
									className="text-xl font-bold text-ink"
								>
									{formatToneAlignmentVerdict(toneAlignment, uiLanguage)}
								</p>
								<span
									data-testid="tone-detected-voice"
									className="text-xs font-semibold text-ink-secondary"
								>
									{formatDetectedToneVoice(
										toneAlignment.dominantProfile,
										toneAlignment.dominantPercent,
										uiLanguage,
									)}
								</span>
							</div>
							<p
								data-testid="tone-alignment-driver"
								className="text-xs text-ink-secondary"
							>
								{formatToneDriver(toneAlignment.driver, uiLanguage)}
							</p>
						</>
					) : (
						<>
							<p
								data-testid="tone-alignment-verdict"
								className="text-xl font-bold text-ink"
							>
								—
							</p>
							<p className="text-xs text-ink-secondary">
								{isAnalyzingTone
									? t.parameters.analyzing
									: t.parameters.tonePlaceholder}
							</p>
						</>
					)}
				</div>

				<div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
					{TARGET_TONE_PROFILES.map((profile) => {
						const isSelected = profile === targetTone;
						const profilePercent =
							toneAlignment !== null
								? formatToneProfilePercent(
										toneAlignment.percentages[profile],
										uiLanguage,
									)
								: "—";
						return (
							<div
								key={profile}
								data-testid={`tone-profile-slot-${profile.toLowerCase()}`}
								className={`flex flex-col rounded-lg border px-3 py-2 ${
									isSelected
										? "border-accent bg-accent-soft"
										: "border-line bg-tone-slot"
								}`}
							>
								<span
									className={`text-xs font-semibold ${
										isSelected ? "text-accent-ink" : "text-ink-secondary"
									}`}
								>
									{t.toneProfiles[profile]}
								</span>
								<span className="mt-0.5 text-xs font-medium text-ink-muted">
									{profilePercent}
								</span>
							</div>
						);
					})}
				</div>
			</section>
		</section>
	);
}
