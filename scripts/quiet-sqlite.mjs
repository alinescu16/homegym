// Hides Node's "SQLite is an experimental feature" and nothing else.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (/** @type {string | Error} */ warning, /** @type {unknown[]} */ ...rest) => {
	if (rest[0] === 'ExperimentalWarning' && String(warning).startsWith('SQLite ')) return;
	Reflect.apply(emitWarning, process, [warning, ...rest]);
};
