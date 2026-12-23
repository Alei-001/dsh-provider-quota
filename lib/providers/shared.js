/**
 * Shapes every adapter builds, so the client half never learns which upstream
 * an adapter reads. A window is either **measured** (`used`/`remaining`, drawn
 * as a meter) or **valued** (`value` + `valueNumber`, drawn as text) — that is
 * what lets a windowed subscription and a pay-as-you-go balance share one panel.
 *
 * `valueNumber` is the numeric amount behind `value`, and it is what a balance
 * warning is compared against: the host decides a window's tone from it, so the
 * UI never has to parse a formatted amount. An adapter that can only produce the
 * text may pass null, and that window simply carries no tone.
 */

/**
 * An adapter error carrying a machine-readable code. `invalidate` marks the
 * failures that make any cached balance untrustworthy — signed out, credential
 * missing or rejected — so the Host and the browser drop the stale snapshot
 * instead of showing the previous account's numbers beside a warning.
 */
export function quotaError(code, message, invalidate = false, key = null, params = null) {
	const error = new Error(message);
	error.code = code;
	error.invalidate = invalidate === true;
	if (typeof key === 'string' && key.length > 0) error.key = key;
	if (params !== null && typeof params === 'object' && !Array.isArray(params)) error.params = params;
	return error;
}

/** Whether a failed read must clear the provider's cached snapshot. */
export function invalidatesSnapshot(error) {
	return error !== null && typeof error === 'object' && error.invalidate === true;
}

/**
 * The provider profile the Host resolved from DSH's live model settings, or a
 * clear refusal. Adapters must never fall back to a guessed wallet or endpoint:
 * querying the wrong one would show another account's numbers.
 */
export function requireProfile(io, providerId) {
	const profile = io !== null && io !== undefined ? io.profile : null;
	if (profile === null || profile === undefined || typeof profile !== 'object') {
		throw quotaError(
			'provider-config-missing',
			`无法解析 ${providerId} 的 DSH 配置：请在「设置 → 模型」中重新保存该供应商`,
			false,
			'errProviderConfigMissing',
			{ provider: providerId },
		);
	}
	return profile;
}

/** A provider's credential reference: its explicit apiKeyEnv, else its adapter's native environment. */
export function credentialRefOf(profile, providerId) {
	if (typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.length > 0) return profile.apiKeyEnv;
	const native = profile.entry !== null && typeof profile.entry === 'object' ? profile.entry : null;
	const names = native !== null && native.nativeAuth !== null && typeof native.nativeAuth === 'object' && Array.isArray(native.nativeAuth.env)
		? native.nativeAuth.env
		: [];
	for (const name of names) {
		if (typeof name === 'string' && name.length > 0) return name;
	}
	throw quotaError(
		'provider-credential-unknown',
		`无法确定 ${providerId} 的凭据引用：请在「设置 → 模型」中为该供应商设置 API Key 来源，或改用已保存的 API Key`,
		false,
		'errProviderCredentialUnknown',
		{ provider: providerId },
	);
}

/** The provider's configured endpoint, then adapter/environment defaults, then the shipped one. */
export function baseURLOf(profile, envNames, fallback) {
	if (typeof profile.baseURL === 'string' && profile.baseURL.length > 0) return profile.baseURL;
	const entry = profile.entry !== null && typeof profile.entry === 'object' ? profile.entry : {};
	const names = [
		...(Array.isArray(entry.baseURLEnv) ? entry.baseURLEnv : []),
		...(Array.isArray(envNames) ? envNames : []),
	];
	for (const name of names) {
		const value = typeof process !== 'undefined' && process.env !== undefined ? process.env[name] : undefined;
		if (typeof value === 'string' && value.length > 0) return value;
	}
	if (typeof entry.defaultBaseURL === 'string' && entry.defaultBaseURL.length > 0) return entry.defaultBaseURL;
	return fallback;
}

/** A finite number, or null. */
export function numberOrNull(value) {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A decimal string (or number) from an upstream, as a finite number or null. */
export function amountOrNull(value) {
	if (typeof value === 'number') return numberOrNull(value);
	if (typeof value !== 'string' || value.trim() === '') return null;
	const parsed = Number(value.trim());
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * One amount as display text, currency excluded — the adapter prefixes that.
 *
 * Two decimals, rounded: an upstream's full precision (`-0.0047610200000000`)
 * has no business in a UI. A sub-cent amount rounds to `0.00`, which is what a
 * currency display should show; the sign and the magnitude survive in
 * `valueNumber`, and that — not this text — is what a balance warning compares.
 * @param value - the amount, as a number or an upstream's decimal string.
 * @returns the text to show, or '—' when there is no amount.
 */
export function formatAmount(value) {
	const amount = amountOrNull(value);
	if (amount === null) return '—';
	return (Math.round(amount * 100) / 100).toFixed(2);
}

/**
 * One percentage window. `percent` is quota **used**, so remaining is its
 * complement; the client draws the meter by remaining.
 * @param key - stable window key.
 * @param label - human label, owned by the adapter.
 * @param raw - the adapter's own payload for this window.
 * @returns a normalised window.
 */
export function percentWindow(key, label, raw, labelKey = null) {
	const percent = numberOrNull(raw === null || raw === undefined ? undefined : raw.percent);
	const status = raw !== null && raw !== undefined && typeof raw.status === 'string' ? raw.status : null;
	return {
		key,
		label,
		...(typeof labelKey === 'string' ? { labelKey } : {}),
		used: percent === null ? null : Math.round(percent * 10) / 10,
		remaining: percent === null ? null : Math.round((100 - percent) * 10) / 10,
		resetsAt: raw !== null && raw !== undefined && typeof raw.resetsAt === 'string' ? raw.resetsAt : null,
		value: null,
		valueNumber: null,
		hint: status !== null && status !== 'ok' ? status : null,
	};
}

/**
 * One value-only window: a balance, which has no percentage and no reset.
 * @param key - stable window key.
 * @param label - human label, owned by the adapter.
 * @param value - the already-formatted amount, currency included.
 * @param hint - optional note, e.g. an unavailable balance.
 * @param valueNumber - the amount behind the text, for the host's balance
 *   warning; null when the adapter has no number to give.
 * @returns a normalised window.
 */
export function valueWindow(key, label, value, hint = null, valueNumber = null) {
	return { key, label, used: null, remaining: null, resetsAt: null, value, valueNumber: amountOrNull(valueNumber), hint };
}
