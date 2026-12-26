/** Keeps the screen on until the returned function is called; does without it if refused. */
export function keepAwake(): () => void {
	let lock: WakeLockSentinel | undefined;
	let ended = false;

	const ask = async () => {
		if (!navigator.wakeLock || document.visibilityState !== 'visible') return;
		try {
			const granted = await navigator.wakeLock.request('screen');
			if (ended) await granted.release();
			else lock = granted;
		} catch {
			// Refused, for example with a low battery.
		}
	};
	// The browser takes it away from a hidden page.
	const onvisible = () => void ask();

	void ask();
	document.addEventListener('visibilitychange', onvisible);
	return () => {
		ended = true;
		document.removeEventListener('visibilitychange', onvisible);
		void lock?.release().catch(() => {});
	};
}
