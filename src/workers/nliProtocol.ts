import type { BenefitVsSpecResult } from "../engine/benefitVsSpec";
import type { OpeningHookResult } from "../engine/openingHook";
import type { SpamAnalysisResult } from "../engine/spam";
import type { SupportedLanguage } from "../engine/textHelpers";
import type { ToneVoiceResult } from "../engine/toneAlignment";

export const NLI_MODEL_ID =
	"onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX";

export const SPAM_NLI_CANDIDATE_LABELS = [
	"a get-rich-quick scam or urgent threat",
	"software documentation, business copy, or a meeting notice",
] as const;

export const SPAM_NLI_RISKY_LABEL = SPAM_NLI_CANDIDATE_LABELS[0];
export const SPAM_NLI_HYPOTHESIS_TEMPLATE = "This text is {}.";

export const BVS_NLI_BENEFIT_LABEL =
	"helps the customer save time, feel better, or achieve faster results";
export const BVS_NLI_SPEC_LABEL =
	"describes software architecture, hardware specs, dimensions, or technical settings";
export const BVS_NLI_PAIN_LABEL =
	"bad news about mistakes, delays, or losing customers";
export const BVS_NLI_OFFICE_LABEL =
	"a polite greeting, meeting schedule, or routine office notice";

export const BVS_NLI_CANDIDATE_LABELS = [
	BVS_NLI_BENEFIT_LABEL,
	BVS_NLI_SPEC_LABEL,
	BVS_NLI_PAIN_LABEL,
	BVS_NLI_OFFICE_LABEL,
] as const;

export const BVS_NLI_HYPOTHESIS_TEMPLATE = "This sentence {}.";

export const OPENING_HOOK_NLI_PAIN_LABEL =
	"bad news about a costly problem, delay, or losing customers";
export const OPENING_HOOK_NLI_PROMISE_LABEL =
	"positive and promises a better outcome or saving time";
export const OPENING_HOOK_NLI_FLAT_LABEL =
	"a greeting, newsletter welcome, meeting notes, or software spec";

export const OPENING_HOOK_NLI_CANDIDATE_LABELS = [
	OPENING_HOOK_NLI_PAIN_LABEL,
	OPENING_HOOK_NLI_PROMISE_LABEL,
	OPENING_HOOK_NLI_FLAT_LABEL,
] as const;

export const OPENING_HOOK_NLI_HYPOTHESIS_TEMPLATE = "This is {}.";

export const TONE_NLI_CASUAL_LABEL =
	"a friendly, relaxed, conversational message among peers";
export const TONE_NLI_CORPORATE_LABEL =
	"a formal business announcement, board report, or company policy";
export const TONE_NLI_SALES_LABEL =
	"persuasive sales and marketing copy pitching benefits to win customers";
export const TONE_NLI_TECHNICAL_LABEL =
	"technical engineering documentation about software, APIs, or architecture";

export const TONE_NLI_CANDIDATE_LABELS = [
	TONE_NLI_CASUAL_LABEL,
	TONE_NLI_CORPORATE_LABEL,
	TONE_NLI_SALES_LABEL,
	TONE_NLI_TECHNICAL_LABEL,
] as const;

export const TONE_NLI_HYPOTHESIS_TEMPLATE = "This text is {}.";

export type WorkerInitStatus = "downloading" | "ready" | "error";

export type MainToWorkerMessage =
	| { readonly type: "init" }
	| {
			readonly type: "analyze";
			readonly requestId: number;
			readonly text: string;
			readonly language: SupportedLanguage;
	  };

export type WorkerToMainMessage =
	| {
			readonly type: "status";
			readonly status: "downloading";
			readonly progress: number;
			readonly file?: string;
	  }
	| {
			readonly type: "status";
			readonly status: "ready";
	  }
	| {
			readonly type: "status";
			readonly status: "error";
			readonly message: string;
	  }
	| {
			readonly type: "spam-result";
			readonly requestId: number;
			readonly result: SpamAnalysisResult;
	  }
	| {
			readonly type: "benefit-vs-spec-result";
			readonly requestId: number;
			readonly result: BenefitVsSpecResult;
	  }
	| {
			readonly type: "opening-hook-result";
			readonly requestId: number;
			readonly result: OpeningHookResult;
	  }
	| {
			readonly type: "tone-voice-result";
			readonly requestId: number;
			readonly result: ToneVoiceResult;
	  }
	| {
			readonly type: "analysis-complete";
			readonly requestId: number;
	  }
	| {
			readonly type: "analysis-error";
			readonly requestId: number;
			readonly message: string;
	  };
