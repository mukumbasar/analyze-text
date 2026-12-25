import { env, pipeline } from "@huggingface/transformers";
import { NLI_MODEL_ID, type WorkerToMainMessage } from "./nliProtocol";
import {
	createNliWorkerHandler,
	type NliProgressEvent,
	type ZeroShotClassifierFn,
} from "./nliWorkerHandler";

// Strictly load remote quantized ONNX weights into the browser cache (no local model fs lookup).
env.allowLocalModels = false;
env.useBrowserCache = true;

const workerScope = self as unknown as {
	postMessage: (message: WorkerToMainMessage) => void;
	addEventListener: (
		type: "message",
		listener: (event: MessageEvent<unknown>) => void,
	) => void;
};

const handler = createNliWorkerHandler({
	loadClassifier: async (onProgress) => {
		const loadedPipeline = await pipeline(
			"zero-shot-classification",
			NLI_MODEL_ID,
			{
				device: "wasm",
				dtype: "q8",
				progress_callback: (info) => {
					onProgress(info as NliProgressEvent);
				},
			},
		);

		const classify: ZeroShotClassifierFn = async (
			text,
			candidateLabels,
			options,
		) => {
			const input = Array.isArray(text) ? [...text] : (text as string);
			return loadedPipeline(input, [...candidateLabels], {
				...(options?.hypothesis_template !== undefined
					? { hypothesis_template: options.hypothesis_template }
					: {}),
				...(options?.multi_label !== undefined
					? { multi_label: options.multi_label }
					: {}),
			});
		};

		return classify;
	},
	postMessage: (message) => {
		workerScope.postMessage(message);
	},
});

workerScope.addEventListener("message", (event) => {
	void handler.handleMessage(event.data);
});
