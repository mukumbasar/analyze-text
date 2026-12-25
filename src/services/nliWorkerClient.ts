import type { SupportedLanguage } from "../engine/textHelpers";
import type {
	MainToWorkerMessage,
	WorkerToMainMessage,
} from "../workers/nliProtocol";

export type WorkerMessageListener = (message: WorkerToMainMessage) => void;

export interface NliWorkerClient {
	init: () => void;
	analyze: (text: string, language: SupportedLanguage) => number;
	cancelPending: () => void;
	subscribe: (listener: WorkerMessageListener) => () => void;
	terminate: () => void;
}

class BrowserNliWorkerClient implements NliWorkerClient {
	private worker: Worker | null = null;
	private listeners = new Set<WorkerMessageListener>();
	private latestRequestId = 0;

	private emit(message: WorkerToMainMessage): void {
		for (const listener of this.listeners) {
			listener(message);
		}
	}

	private ensureWorker(): Worker | null {
		if (this.worker !== null) {
			return this.worker;
		}

		if (typeof Worker === "undefined") {
			this.emit({
				type: "status",
				status: "error",
				message: "Web Workers are not supported in this browser environment.",
			});
			return null;
		}

		try {
			const worker = new Worker(
				new URL("../workers/nli.worker.ts", import.meta.url),
				{ type: "module" },
			);

			worker.addEventListener("message", (event: MessageEvent<unknown>) => {
				const data = event.data as WorkerToMainMessage | undefined;
				if (!data || typeof data !== "object" || !("type" in data)) {
					return;
				}

				if (
					(data.type === "spam-result" ||
						data.type === "benefit-vs-spec-result" ||
						data.type === "opening-hook-result" ||
						data.type === "tone-voice-result" ||
						data.type === "analysis-complete" ||
						data.type === "analysis-error") &&
					data.requestId !== this.latestRequestId
				) {
					return;
				}

				this.emit(data);
			});

			worker.addEventListener("error", (event: ErrorEvent) => {
				this.emit({
					type: "status",
					status: "error",
					message:
						event.message && event.message.trim().length > 0
							? event.message
							: "Unexpected error in the NLI Web Worker.",
				});
			});

			this.worker = worker;
			return worker;
		} catch (error) {
			const message =
				error instanceof Error && error.message.trim().length > 0
					? error.message
					: "Unable to create the NLI Web Worker.";
			this.emit({ type: "status", status: "error", message });
			return null;
		}
	}

	private post(message: MainToWorkerMessage): void {
		const worker = this.ensureWorker();
		worker?.postMessage(message);
	}

	init(): void {
		this.post({ type: "init" });
	}

	analyze(text: string, language: SupportedLanguage): number {
		this.latestRequestId += 1;
		const requestId = this.latestRequestId;
		this.post({
			type: "analyze",
			requestId,
			text,
			language,
		});
		return requestId;
	}

	cancelPending(): void {
		this.latestRequestId += 1;
	}

	subscribe(listener: WorkerMessageListener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	terminate(): void {
		if (this.worker !== null) {
			this.worker.terminate();
			this.worker = null;
		}
		this.listeners.clear();
		this.latestRequestId = 0;
	}
}

let activeClient: NliWorkerClient | null = null;

export function getNliWorkerClient(): NliWorkerClient {
	if (activeClient === null) {
		activeClient = new BrowserNliWorkerClient();
	}
	return activeClient;
}

export function setNliWorkerClient(client: NliWorkerClient | null): void {
	if (activeClient !== null && activeClient !== client) {
		activeClient.terminate();
	}
	activeClient = client;
}
