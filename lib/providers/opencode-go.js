/**
 * OpenCode Go — a subscription with three rolling dollar windows.
 *
 * Go documents no usage endpoint: the docs point at the console, and both
 * requests for a programmatic surface are still open upstream
 * (anomalyco/opencode#16017 and #31084). The console reads its own windows from
 * this endpoint, and it answers a Go API key directly — no console session and
 * no `x-opencode-session` header. Limits are per-model monthly dollar caps, of
 * which the 5-hour window is 20% and the week 50%; the endpoint reports the
 * aggregate percentage already, so nothing is recomputed here.
 */
import { baseURLOf, credentialRefOf, percentWindow, quotaError, requireProfile } from './shared.js';

/** Provider ids this adapter answers for, as the host's `llm` registry names them. */
export const ids = ['opencode-go'];

/** Shown in the panel header while this provider is active. */
export const label = 'OpenCode Go';

const PROVIDER = 'opencode-go';
const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go/v1';

const WINDOWS = [
	{ key: 'rolling', label: '5 小时窗口', labelKey: 'windowRolling' },
	{ key: 'weekly', label: '本周', labelKey: 'windowWeekly' },
	{ key: 'monthly', label: '本月', labelKey: 'windowMonthly' },
];

/**
 * @param io - host-supplied credential resolver and JSON transport.
 * @returns the provider's windows, largest horizon last.
 */
export async function read(io) {
	const providerId = typeof io.providerId === 'string' ? io.providerId : PROVIDER;
	const profile = requireProfile(io, providerId);
	const credential = credentialRefOf(profile, providerId);
	const key = await io.credential(credential);
	let endpoint;
	try {
		const baseURL = baseURLOf(profile, [], DEFAULT_BASE_URL);
		endpoint = new URL('usage', baseURL.endsWith('/') ? baseURL : `${baseURL}/`).toString();
	} catch {
		throw quotaError(
			'provider-endpoint-invalid',
			`${providerId} 的请求地址无效：请在「设置 → 模型」中检查 baseURL`,
			false,
			'errEndpointInvalid',
			{ provider: providerId },
		);
	}
	const body = await io.json(endpoint, { authorization: `Bearer ${key}` });
	const usage = body !== null && typeof body === 'object' ? body.usage : null;
	if (usage === null || usage === undefined || typeof usage !== 'object') {
		throw quotaError(
			'opencode-usage-missing',
			'OpenCode Go 用量接口的响应缺少 usage 字段',
			false,
			'errOpenCodeMissingUsage',
		);
	}
	const windows = [];
	for (const window of WINDOWS) {
		const raw = usage[window.key];
		if (raw === null || raw === undefined || typeof raw !== 'object') continue;
		windows.push(percentWindow(window.key, window.label, raw, window.labelKey));
	}
	if (windows.length === 0) {
		throw quotaError(
			'opencode-no-windows',
			'OpenCode Go 用量接口没有返回任何窗口',
			false,
			'errOpenCodeNoWindows',
		);
	}
	return { label, primary: windows[0].key, windows };
}
