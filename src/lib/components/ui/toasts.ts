import { toast } from '@ui-sdk/svelte/toast';

export function showToast(message: string): string {
	return toast(message);
}

export function showError(message: string): string {
	return toast.error(message, { duration: 8000 });
}

/** Closes a toast early; an undo then expires. */
export function dismissToast(id: string): void {
	toast.dismiss(id);
}

/** Those on screen that offer to take something back. */
const undos = new Set<string>();

/** Closes them, so that what they could take back is final. */
export function dismissUndos(): void {
	for (const id of [...undos]) dismissToast(id);
}

/**
 * Offers to take a change back. Exactly one callback runs, once: `onundo` when
 * "Anulează" is pressed, `onexpire` however else the toast goes away.
 */
export function showUndo(options: {
	message: string;
	onundo: () => void;
	onexpire: () => void;
}): string {
	let settled = false;
	const settle = (callback: () => void) => {
		if (settled) return;
		settled = true;
		undos.delete(id);
		callback();
	};
	const id = toast(options.message, {
		duration: 8000,
		action: { label: 'Anulează', onAction: () => settle(options.onundo) },
		onDismiss: ({ reason }) => {
			if (reason !== 'action') settle(options.onexpire);
		}
	});
	undos.add(id);
	return id;
}
