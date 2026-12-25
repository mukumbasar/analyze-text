export interface DebouncedFunction<TArgs extends readonly unknown[]> {
	(...args: TArgs): void;
	cancel: () => void;
	flush: () => void;
}

export function debounce<TArgs extends readonly unknown[]>(
	fn: (...args: TArgs) => void,
	delayMs: number,
): DebouncedFunction<TArgs> {
	let timerId: ReturnType<typeof setTimeout> | null = null;
	let pendingArgs: TArgs | null = null;

	const debounced = (...args: TArgs): void => {
		pendingArgs = args;
		if (timerId !== null) {
			clearTimeout(timerId);
		}
		timerId = setTimeout(() => {
			timerId = null;
			const nextArgs = pendingArgs;
			pendingArgs = null;
			if (nextArgs !== null) {
				fn(...nextArgs);
			}
		}, delayMs);
	};

	debounced.cancel = (): void => {
		if (timerId !== null) {
			clearTimeout(timerId);
			timerId = null;
		}
		pendingArgs = null;
	};

	debounced.flush = (): void => {
		if (timerId !== null) {
			clearTimeout(timerId);
			timerId = null;
		}
		const nextArgs = pendingArgs;
		pendingArgs = null;
		if (nextArgs !== null) {
			fn(...nextArgs);
		}
	};

	return debounced;
}
