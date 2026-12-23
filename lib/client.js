/**
 * Client half of the provider quota plugin.
 *
 * The chip is provider-aware. It reads the session's durable model selection
 * from the shared `modelDirectories` store — the same state the composer's model
 * seat and the `/model` popup write — and asks the host for that provider's
 * quota. A provider the host has no adapter for renders **nothing at all**:
 * the cell stays empty rather than showing another vendor's numbers.
 *
 * The panel draws whatever windows the adapter returned, so one renderer serves
 * a windowed subscription (percentages, reset times, meters) and a
 * pay-as-you-go balance (an amount, no percentage) without knowing which is
 * which beyond whether a window carries `remaining`.
 *
 * Settings live in their own `settings.section` page. The bundle's Plugins page
 * registers only a release notice; keeping that key occupied also stops the
 * Plugins page from embedding the settings page a second time.
 *
 * Every control is local. Harness Client packages are not loadable modules
 * (`references/practices.md`: `dsh.client.inject` orders activation only), so
 * the button, capsule, status dot, icons and settings page here are this
 * package's own markup, and the panel paints the host's popover material
 * instead of borrowing the shared surface. The only shared styling dependency
 * is the theme's own variables.
 *
 * All visible text comes from the dictionaries registered with the Client
 * locale service under `NS`; each component reads the `t` the slot kit hands a
 * registration that declares `locale`. A component rendered without that kit —
 * this package's own test harness — falls back to the shipped Chinese
 * dictionary, which is the same table, not a second copy of the copy.
 */
window.__ModuleLoader__.load({
	id: "dsh-provider-quota",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;

		var React = require("react");

		var h = React.createElement;
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useRef = React.useRef;
		var useCallback = React.useCallback;
		var useSyncExternalStore = React.useSyncExternalStore;

		/** The locale namespace this package registers and renders under. */
		var NS = "provider-quota";
		var USAGE_ROUTE = "dsh-provider-quota/usage";
		var PROVIDERS_ROUTE = "dsh-provider-quota/providers";
		var POLL_MS = 300000;
		/** Ring weights: the composer mark is 2px; the 76px hero keeps the same
		 * hairline feel at 4px rather than scaling the chip stroke up. */
		var RING_STROKE = { chip: 2, hero: 4 };
		/**
		 * The version check's own clocks. Nothing about a release is a user
		 * action, so the card asks on mount, again whenever the reader comes back
		 * to the tab, and on a slow beat while the tab stays open.
		 *
		 * GitHub answers sixty unauthenticated requests an hour per address, and a
		 * check spends two or three of them, so the cadence is budgeted rather
		 * than merely slow: a return inside `RECHECK_MIN_MS` costs nothing, and
		 * `CHECKS_PER_HOUR` bounds an hour of flipping between windows — a reader
		 * who alt-tabs every minute must not turn that into a rate limit. The
		 * retry is one extra attempt after a check that could not answer, because
		 * an answer that never came is the one worth asking twice for.
		 */
		var RECHECK_MS = 900000;
		var RECHECK_MIN_MS = 300000;
		var RETRY_MS = 60000;
		var CHECKS_PER_HOUR = 6;

		/**
		 * Where this package updates itself from. The check reads the GitHub REST
		 * API without credentials, so the repository stays public; the install
		 * itself goes through the profile's package manager, never through us.
		 */
		var REPO = "Alei-001/dsh-provider-quota";
		var BRANCH = "main";
		var GITHUB_API = "https://api.github.com/repos/" + REPO;
		/** The finished-update notice a client reload must survive; one tab, one message. */
		var UPDATE_NOTICE_KEY = "dsh-provider-quota/updated";

		/**
		 * The spec the plugin manager is asked to install: the **alias** form
		 * (`name@github:owner/repo#commit`), for two measured reasons. `pnpm add`
		 * only re-resolves when the specifier changes, so the commit in the
		 * fragment is what turns a reinstall into an update — the same spec twice
		 * answers "Already up to date" in half a second. And the alias form keeps
		 * the manager's GitHub connection pre-check out of the path, which a bare
		 * `github:` spec trips over with a five-second timeout.
		 */
		function installSpecFor(sha) {
			return "dsh-provider-quota@github:" + REPO + "#" + sha;
		}

		/**
		 * The English dictionary. Every key is also in `ZH`; a key missing from
		 * the active dictionary renders as the key itself, which is why the smoke
		 * suite asserts the two tables have the same keys.
		 */
		var EN = {
			badgePlan: "Plan quota",
			badgeBalance: "Account balance",
			refresh: "Refresh",
			close: "Close",
			quotaAria: "{name} quota",
			providerDeepSeekAccount: "DeepSeek account",
			windowRolling: "5-hour window",
			windowWeekly: "This week",
			windowMonthly: "This month",
			windowAccountBalance: "Account balance",
			windowAccountBalanceCurrency: "Account balance ({currency})",
			windowBonusBalance: "Bonus balance",
			windowBonusBalanceCurrency: "Bonus balance ({currency})",
			hintUnavailable: "Unavailable",
			remainingQuota: "Remaining quota",
			usedPercent: "Used {percent}%",
			remainingPercent: "{percent}% left",
			barLabel: "{label}: {percent}% left",
			loading: "Reading quota…",
			updatedAt: "Updated {time}",
			neverFetched: "Not fetched yet",
			waitingData: "Waiting for data",
			autoRefresh: "Refreshes every {n} minutes",
			resetUnknown: "Reset time unknown",
			resetSoon: "Resets shortly",
			resetMinutes: "Resets in {n} min",
			resetHours: "Resets in {n} h",
			resetDays: "Resets in {n} d",
			resetAt: "{phrase} ({absolute})",
			dateAt: "{month}/{day} {time}",
			chipTitleMeasured: "{name} {window}: {remaining}% left (used {used}%) · {reset}",
			chipTitleValued: "{name} {window} {value}",
			chipTitlePending: "{name} quota",
			settingsTitle: "Provider quota",
			movedHint: "Thresholds and provider diagnostics are now in Settings → Provider quota.",
			groupThresholds: "Display thresholds",
			groupReading: "Read settings",
			sectionProviders: "Providers this host can measure",
			none: "None",
			reading: "Reading…",
			readFailed: "Read failed",
			readFailedDetail: "Read failed: {error}",
			updateAvailable: "Version {version} is available",
			updateInstalled: "Installed {version}",
			update: "Update",
			updating: "Updating…",
			updatedTitle: "Updated to {version}",
			updateApplied: "The client half reloads by itself",
			updateRestart: "The client half reloads by itself; a host-half change needs a DSH restart",
			updateFailed: "Update failed: {error}",
			updateBlockedPinned: "This installation is not pinned to a full commit, so it cannot update in place. Reinstall it from a pinned commit (see README).",
			checkUnreadable: "Cannot read the installed or the published version",
			checkFailed: "Version check failed: {error}",
			dismiss: "Dismiss",
			fieldWarn: "Warning threshold",
			fieldWarnHint: "Turns amber at or below this remaining percentage",
			fieldDanger: "Danger threshold",
			fieldDangerHint: "Turns red at or below this remaining percentage",
			fieldInterval: "Read interval",
			fieldIntervalHint: "Shortest gap between two upstream reads, in milliseconds (15000 = 15 s)",
			fieldTimeout: "Read timeout",
			fieldTimeoutHint: "Deadline for one upstream read, in milliseconds (10000 = 10 s)",
			fieldWarnValue: "Balance warning amount",
			fieldWarnValueHint: "Turns an amount window such as an API balance amber at or below this amount; 0 disables it",
			fieldDangerValue: "Balance danger amount",
			fieldDangerValueHint: "Turns an amount window red at or below this amount; 0 disables it",
			save: "Save",
			saving: "Saving…",
			restore: "Restore defaults",
			saved: "Saved and applied",
			restored: "Defaults restored",
			noChanges: "Nothing to save",
			writeRefused: "The Host refused this write; check the values and try again",
			noForm:
				"This entry has no writable form right now (the Host offered none): the thresholds come from the Host's own configuration, the interval and timeout have no source to show, and the profile's cordis.patch.yml can be edited directly.",
			readOnly: "The Host is not accepting changes to this configuration right now.",
			errRequired: "Enter a number",
			errNumber: "Not a valid number",
			errInteger: "Must be a whole number",
			errRange: "Must be between {min} and {max}",
			errDangerAboveWarn: "The danger threshold cannot be above the warning threshold",
			errValueInverted: "The danger amount cannot be above the warning amount",
			errField: "{field}: {error}",
			errGenericRead: "Could not read quota",
			errNetwork: "Could not reach the plugin host: {detail}",
			errCredentialMissing:
				"Credential {name} is not configured: set a record for that name in DSH credentials, or export the same-named environment variable",
			errUpstreamStatus: "Upstream returned {status}{detail}",
			errUpstreamTimeout: "Upstream did not answer within {limit}ms",
			errProviderConfigMissing: "Cannot resolve the DSH configuration for {provider}: reopen and save it under Settings → Models",
			errProviderCredentialUnknown: "Cannot determine the credential reference for {provider}: set its API key source under Settings → Models",
			errEndpointInvalid: "The endpoint for {provider} is invalid: check its baseURL under Settings → Models",
			errOpenCodeMissingUsage: "The OpenCode Go usage endpoint returned no usage object",
			errOpenCodeNoWindows: "The OpenCode Go usage endpoint returned no windows",
			errDeepSeekNoBalance: "The DeepSeek balance endpoint returned no balance information",
			errAccountServiceMissing: "The DSH account service (deepseekAccount) is not enabled, so the account quota cannot be read",
			errAccountSignedOut: "Not signed in to the DeepSeek account: sign in under Settings → Account, then read the quota",
			errAccountRejected: "The DeepSeek account balance request was rejected; the sign-in may have expired — sign in again",
			errAccountQueryFailed: "The DeepSeek account balance query failed: the Platform returned no balance",
			errAccountNoWallets: "The DeepSeek account balance query succeeded but returned no wallet",
		};

		/** The Chinese dictionary — the same keys, and the fallback table. */
		var ZH = {
			badgePlan: "套餐余量",
			badgeBalance: "账户余额",
			refresh: "刷新",
			close: "关闭",
			quotaAria: "{name} 余量",
			providerDeepSeekAccount: "DeepSeek 账号",
			windowRolling: "5 小时窗口",
			windowWeekly: "本周",
			windowMonthly: "本月",
			windowAccountBalance: "账户余额",
			windowAccountBalanceCurrency: "账户余额（{currency}）",
			windowBonusBalance: "赠送余额",
			windowBonusBalanceCurrency: "赠送余额（{currency}）",
			hintUnavailable: "不可用",
			remainingQuota: "剩余配额",
			usedPercent: "已用 {percent}%",
			remainingPercent: "剩余 {percent}%",
			barLabel: "{label}剩余 {percent}%",
			loading: "正在读取余量…",
			updatedAt: "更新于 {time}",
			neverFetched: "尚未获取",
			waitingData: "等待数据",
			autoRefresh: "每 {n} 分钟自动刷新",
			resetUnknown: "重置时间未知",
			resetSoon: "即将重置",
			resetMinutes: "{n} 分钟后重置",
			resetHours: "{n} 小时后重置",
			resetDays: "{n} 天后重置",
			resetAt: "{phrase}（{absolute}）",
			dateAt: "{month}月{day}日 {time}",
			chipTitleMeasured: "{name} {window}剩余 {remaining}%（已用 {used}%）· {reset}",
			chipTitleValued: "{name} {window} {value}",
			chipTitlePending: "{name} 余量",
			settingsTitle: "供应商额度",
			movedHint: "阈值与诊断已移到「设置 → 供应商额度」。",
			groupThresholds: "显示阈值",
			groupReading: "读取设置",
			sectionProviders: "本机可测量的供应商",
			none: "无",
			reading: "读取中…",
			readFailed: "读取失败",
			readFailedDetail: "读取失败：{error}",
			updateAvailable: "有新版本 v{version}",
			updateInstalled: "当前 v{version}",
			update: "更新",
			updating: "更新中…",
			updatedTitle: "已更新到 v{version}",
			updateApplied: "客户端半会自动重载",
			updateRestart: "客户端半会自动重载；宿主半的改动要重启 DSH 才生效",
			updateFailed: "更新失败：{error}",
			updateBlockedPinned: "当前安装未固定到完整 commit，不能在应用内更新。请按 README 重新安装并固定 commit。",
			checkUnreadable: "读不到已安装版本或仓库版本",
			checkFailed: "版本检查失败：{error}",
			dismiss: "知道了",
			fieldWarn: "预警阈值",
			fieldWarnHint: "剩余等于或低于该百分比时显示提醒色",
			fieldDanger: "危险阈值",
			fieldDangerHint: "剩余等于或低于该百分比时显示危险色",
			fieldInterval: "读取间隔",
			fieldIntervalHint: "两次上游读取之间的最短间隔（毫秒，15000 = 15 秒）",
			fieldTimeout: "读取超时",
			fieldTimeoutHint: "单次上游读取的截止时间（毫秒，10000 = 10 秒）",
			fieldWarnValue: "余额预警值",
			fieldWarnValueHint: "金额型窗口（如 API 余额）等于或低于该金额时显示提醒色；填 0 表示不启用",
			fieldDangerValue: "余额危险值",
			fieldDangerValueHint: "金额型窗口等于或低于该金额时显示危险色；填 0 表示不启用",
			save: "保存",
			saving: "保存中…",
			restore: "恢复默认",
			saved: "已保存并立即生效",
			restored: "已恢复默认值",
			noChanges: "没有需要保存的改动",
			writeRefused: "Host 拒绝了这次写入，请核对数值后重试",
			noForm:
				"该条目当前没有可写的表单（Host 未提供）：阈值取自 Host 实际配置，间隔与超时没有可显示的来源；也可以直接编辑 profile 的 cordis.patch.yml。",
			readOnly: "Host 当前不接受修改这项配置。",
			errRequired: "请填写数值",
			errNumber: "不是有效数值",
			errInteger: "必须是整数",
			errRange: "需在 {min}–{max} 之间",
			errDangerAboveWarn: "危险阈值不能高于预警阈值",
			errValueInverted: "余额危险值不能高于余额预警值",
			errField: "{field}：{error}",
			errGenericRead: "读取余量失败",
			errNetwork: "读取失败：连不上插件宿主（{detail}）",
			errCredentialMissing: "未配置凭据 {name}：请在 DSH 凭据中为该名称设置记录，或设置同名环境变量",
			errUpstreamStatus: "上游返回 {status}{detail}",
			errUpstreamTimeout: "上游在 {limit}ms 内没有响应",
			errProviderConfigMissing: "无法解析 {provider} 的 DSH 配置：请在「设置 → 模型」中重新保存该供应商",
			errProviderCredentialUnknown: "无法确定 {provider} 的凭据引用：请在「设置 → 模型」中设置该供应商的 API Key 来源",
			errEndpointInvalid: "{provider} 的请求地址无效：请在「设置 → 模型」中检查 baseURL",
			errOpenCodeMissingUsage: "OpenCode Go 用量接口的响应缺少 usage 字段",
			errOpenCodeNoWindows: "OpenCode Go 用量接口没有返回任何窗口",
			errDeepSeekNoBalance: "DeepSeek 余额接口没有返回余额信息",
			errAccountServiceMissing: "此 DSH 未启用账号服务（deepseekAccount），无法读取账号额度",
			errAccountSignedOut: "尚未登录 DeepSeek 账号：请先在「设置 → 账号」中登录，再查看额度",
			errAccountRejected: "DeepSeek 账号额度读取被拒绝：登录可能已失效，请重新登录",
			errAccountQueryFailed: "DeepSeek 账号额度查询失败：Platform 未返回余额",
			errAccountNoWallets: "DeepSeek 账号额度查询成功，但没有返回任何钱包",
		};

		var DICTS = { en: EN, zh: ZH };

		/** `{name}` substitution, the Client locale service's own template syntax. */
		function fill(template, params) {
			if (params === undefined || params === null) return template;
			return template.replace(/\{(\w+)\}/g, function (match, name) {
				return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match;
			});
		}

		/**
		 * The `t` a component renders with. A registration that declares `locale`
		 * is handed the service's own translator; anything else — a server render,
		 * this package's test harness — reads the shipped Chinese table, so the
		 * copy still lives in exactly one place.
		 */
		function tOf(props) {
			if (props !== null && props !== undefined && typeof props.t === "function") return props.t;
			return function (key, params) {
				var template = Object.prototype.hasOwnProperty.call(ZH, key) ? ZH[key] : key;
				return fill(template, params);
			};
		}

		/** A host-supplied dictionary key, falling back to the Host's own text. */
		function localized(t, key, params, fallback) {
			if (typeof key === "string" && key.length > 0) {
				var value = t(key, params === null || params === undefined ? undefined : params);
				if (typeof value === "string" && value.length > 0 && value !== key) return value;
			}
			return fallback;
		}

		function providerLabelOf(source, t) {
			if (source === null || source === undefined) return "";
			return localized(t, source.labelKey, source.labelParams, typeof source.label === "string" ? source.label : "");
		}

		function windowLabelOf(window, t) {
			if (window === null || window === undefined) return "";
			return localized(t, window.labelKey, window.labelParams, typeof window.label === "string" ? window.label : "");
		}

		function windowHintOf(window, t) {
			if (window === null || window === undefined) return null;
			return localized(t, window.hintKey, window.hintParams, window.hint === undefined ? null : window.hint);
		}

		function failureTextOf(entry, kind, t) {
			if (entry === null || entry === undefined) return null;
			var raw = entry[kind];
			if (raw === null || raw === undefined) return null;
			return localized(t, entry[kind + "Key"], entry[kind + "Params"], raw);
		}

		/*
		 * Only variables the live theme defines are used. The panel paints the
		 * host's popover material (`--dsw-menu-surface-fill` over
		 * `--dsw-menu-backdrop-filter`), which is what the shared menu surface
		 * paints; both are published by the theme package, and each falls back to
		 * an alias token so a rename degrades the surface instead of erasing it.
		 */
		var CSS = [
			".dsog-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 7px;border:0;",
			"border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-secondary);",
			"font:inherit;font-size:12px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease}",
			// The translucent wash DSH's own controls and the web-search chip use;
			// a solid layer fill disappears into the composer's own background.
			".dsog-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			'.dsog-chip[data-open="true"]{background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-primary)}',
			".dsog-chip:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));outline-offset:1px}",
			".dsog-chip-label{font-variant-numeric:tabular-nums;min-width:2.1em;text-align:left}",
			// A balance chip carries no ring, so its label takes the tone instead.
			'.dsog-chip-label[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			'.dsog-chip-label[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			".dsog-ring{display:block;flex:none}",
			".dsog-ring-track{stroke:var(--dsw-alias-border-l2)}",
			'.dsog-ring-value[data-tone="ok"]{stroke:var(--dsw-alias-state-success-primary)}',
			'.dsog-ring-value[data-tone="warn"]{stroke:var(--dsw-alias-state-warn-primary)}',
			'.dsog-ring-value[data-tone="danger"]{stroke:var(--dsw-alias-state-error-primary)}',
			'.dsog-ring-value[data-tone="unknown"]{stroke:var(--dsw-alias-state-idle-primary)}',
			".dsog-ring-value{transition:stroke-dashoffset .35s ease}",
			// The panel is a popover, so it sits in the top layer and escapes the
			// composer row's overflow without a portal. These declarations undo the
			// UA's own popover box (inset:0, margin:auto, border, padding, backdrop)
			// and then paint the host's material.
			".dsog-panel{position:fixed;inset:auto;margin:0;border:.5px solid var(--dsw-alias-border-l3);",
			"border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-1));",
			"backdrop-filter:var(--dsw-menu-backdrop-filter,blur(40px) saturate(150%));",
			"box-shadow:var(--dsw-elevation-panel,0 12px 32px rgba(0,0,0,.28));",
			"z-index:100;width:296px;max-height:min(70vh,520px);overflow:auto;box-sizing:border-box;padding:14px 14px 12px;",
			"color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.45}",
			".dsog-panel::backdrop{background:transparent}",
			".dsog-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}",
			".dsog-header-text{display:flex;align-items:center;gap:6px;min-width:0}",
			".dsog-title{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dsog-actions{display:flex;align-items:center;gap:2px;flex:none}",
			".dsog-icon-button{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;",
			"border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);",
			"cursor:pointer;font:inherit;font-size:12px}",
			".dsog-icon-button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			".dsog-icon-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));outline-offset:1px}",
			".dsog-icon{display:block;flex:none}",
			".dsog-dot{width:7px;height:7px;border-radius:999px;flex:none;background:var(--dsw-alias-state-idle-primary)}",
			'.dsog-dot[data-tone="ok"]{background:var(--dsw-alias-state-success-primary)}',
			'.dsog-dot[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}',
			'.dsog-dot[data-tone="danger"]{background:var(--dsw-alias-state-error-primary)}',
			".dsog-tag{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:999px;",
			"border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px;flex:none}",
			".dsog-hero{display:flex;align-items:center;gap:14px;padding:2px 0 12px}",
			".dsog-hero-ring{position:relative;flex:none;width:76px;height:76px}",
			".dsog-hero-percent{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",
			"font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}",
			'.dsog-hero-percent[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}',
			'.dsog-hero-percent[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			'.dsog-hero-percent[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			".dsog-hero-text{min-width:0}",
			".dsog-hero-title{font-weight:600}",
			".dsog-hero-sub{color:var(--dsw-alias-label-secondary);font-size:12px}",
			".dsog-hero-meta{font-size:12px;font-variant-numeric:tabular-nums;margin-top:2px}",
			".dsog-hero-value{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.2}",
			'.dsog-hero-value[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			'.dsog-hero-value[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			".dsog-muted{color:var(--dsw-alias-label-secondary)}",
			".dsog-row{padding:9px 0 0;border-top:1px solid var(--dsw-alias-border-l1);margin-top:9px}",
			".dsog-row:first-of-type{border-top:0;margin-top:0}",
			".dsog-row-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}",
			".dsog-row-label{font-weight:500}",
			".dsog-row-figures{display:flex;align-items:baseline;gap:6px;font-size:12px;font-variant-numeric:tabular-nums}",
			'.dsog-row-remaining[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}',
			'.dsog-row-remaining[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			'.dsog-row-remaining[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			".dsog-row-used{color:var(--dsw-alias-label-secondary)}",
			".dsog-row-value{font-variant-numeric:tabular-nums}",
			'.dsog-row-value[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			'.dsog-row-value[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			".dsog-bar{position:relative;height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
			".dsog-bar-fill{position:absolute;top:0;bottom:0;left:0;border-radius:999px;transition:width .35s ease}",
			'.dsog-bar-fill[data-tone="ok"]{background:var(--dsw-alias-state-success-primary)}',
			'.dsog-bar-fill[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}',
			'.dsog-bar-fill[data-tone="danger"]{background:var(--dsw-alias-state-error-primary)}',
			'.dsog-bar-fill[data-tone="unknown"]{background:var(--dsw-alias-state-idle-primary)}',
			".dsog-row-foot{color:var(--dsw-alias-label-secondary);font-size:11px;margin-top:5px}",
			".dsog-notice{margin-top:10px;padding:7px 9px;border-radius:8px;font-size:12px;",
			"background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}",
			'.dsog-notice[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			'.dsog-notice[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			".dsog-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;",
			"padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px}",
			// The dedicated Settings page: the same title/card geometry the Models
			// settings use, so it reads as one page with the host's own sections.
			".dsog-settings{display:flex;flex-direction:column;gap:24px;max-width:720px;min-width:0;color:var(--dsw-alias-label-primary)}",
			".dsog-set-title{margin:0;font-size:16px;line-height:24px;font-weight:500}",
			".dsog-set-group{display:flex;flex-direction:column;gap:10px;min-width:0}",
			".dsog-set-heading{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}",
			".dsog-set-card{display:flex;flex-direction:column;box-sizing:border-box;min-width:0;padding:0 16px;",
			"border:0.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill)}",
			".dsog-set-pad{padding:12px 16px;gap:6px}",
			".dsog-field{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0}",
			".dsog-field+.dsog-field{border-top:0.5px solid var(--dsw-alias-border-l2)}",
			".dsog-field-text{display:flex;flex-direction:column;gap:2px;min-width:0}",
			".dsog-field-name{font-size:13px;line-height:20px;font-weight:500}",
			".dsog-input{width:132px;height:34px;box-sizing:border-box;padding:0 10px;flex:none;border-radius:var(--dsw-radius-md);",
			"border:0.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);",
			"font:inherit;font-size:13px;line-height:20px;font-variant-numeric:tabular-nums;text-align:right}",
			".dsog-input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));outline-offset:1px}",
			'.dsog-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}',
			".dsog-input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}",
			".dsog-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
			".dsog-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;",
			"border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);",
			"font:inherit;font-size:13px;line-height:20px;cursor:pointer}",
			".dsog-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
			".dsog-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));outline-offset:1px}",
			".dsog-button:disabled{opacity:.4;cursor:default}",
			".dsog-button-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}",
			".dsog-button-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}",
			".dsog-hint{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}",
			'.dsog-hint[data-tone="danger"]{color:var(--dsw-alias-state-error-primary)}',
			'.dsog-hint[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
			".dsog-diag-list{display:flex;flex-wrap:wrap;gap:6px;min-width:0}",
			".dsog-pill{display:inline-flex;align-items:center;box-sizing:border-box;height:22px;padding:0 8px;border-radius:999px;",
			"border:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);",
			"font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap}",
			"@media (max-width:560px){.dsog-field{align-items:stretch;flex-direction:column;gap:8px}.dsog-input{width:100%}}",
			// A release notice appears only while the remote carries a newer release
			// or a finished update is waiting to be acknowledged. It is the bundle's
			// only Plugins-page surface; the settings page stays in Settings.
			".dsog-update{display:flex;align-items:center;justify-content:space-between;gap:12px;box-sizing:border-box;padding:12px 14px;",
			"border:0.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill)}",
			".dsog-update-text{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:13px;line-height:20px}",
			".dsog-update-title{font-weight:500}",
			".dsog-update .dsog-button{flex:none}",
			".dsog-pd-status{display:flex;flex-direction:column;gap:8px}",
		].join("");

		/**
		 * The stylesheet, rendered into the tree rather than injected once from
		 * `apply`. A tag created at apply time belongs to no lifecycle: if it is
		 * dropped (an HMR swap removes style tags around a plugin's teardown, and
		 * nothing re-creates it afterwards) every class below silently stops
		 * applying, which leaves an unstyled `<button>` and an SVG ring whose
		 * strokes come only from those classes. Riding the React tree means the
		 * styles are present exactly while something they style is on screen.
		 */
		function StyleSheet() {
			// Raw injection, not a text child: React escapes `"` to `&quot;`, and a
			// `<style>` is a raw-text element whose entities are NOT decoded, so
			// every attribute selector (`[data-tone="ok"]`, `[data-open="true"]`)
			// would be silently dead.
			return h("style", {
				"data-provider-quota": "panel",
				dangerouslySetInnerHTML: { __html: CSS },
			});
		}

		/** Candidate absolute paths for one route, nearest first. A sub-path mount
		 * resolves a relative route beneath it, so the root stays as a fallback.
		 */
		function routePaths(relative, baseURI) {
			var root = "/" + relative;
			var primary = root;
			try {
				primary = new URL(relative, baseURI).pathname;
			} catch (error) {
				primary = root;
			}
			return primary === root ? [root] : [primary, root];
		}

		/** One JSON read of a host route, walking the candidate paths on a 404. */
		function readRoute(relative, query) {
			var base = typeof document === "undefined" ? "/" : document.baseURI;
			var paths = routePaths(relative, base);
			var suffix = typeof query === "string" ? query : "";
			function read(index) {
				return fetch(paths[index] + suffix, {
					cache: "no-store",
					credentials: "same-origin",
					headers: { accept: "application/json" },
				}).then(function (response) {
					if (response.status === 404 && index + 1 < paths.length) return read(index + 1);
					return response.json();
				});
			}
			return read(0);
		}

		/** The provider ids this host can measure, cached for the page's lifetime. */
		var adaptedCache = { ids: null, pending: null };
		var ADAPTED_RETRY_MS = 30000;
		var ADAPTED_REFRESH_MS = 300000;

		function loadAdapted(refresh) {
			if (adaptedCache.ids !== null && refresh !== true) return Promise.resolve(adaptedCache.ids);
			if (adaptedCache.pending !== null) return adaptedCache.pending;
			adaptedCache.pending = readRoute(PROVIDERS_ROUTE, null)
				.then(function (body) {
					var list =
						body !== null && typeof body === "object" && body.ok === true && Array.isArray(body.matched)
							? body.matched.filter(function (id) {
									return typeof id === "string";
								})
							: null;
					if (list !== null) {
						adaptedCache.ids = list;
						return list;
					}
					return adaptedCache.ids;
				})
				.catch(function () {
					return adaptedCache.ids;
				})
				.then(function (list) {
					adaptedCache.pending = null;
					return list;
				});
			return adaptedCache.pending;
		}

		/** Per-provider snapshots, so switching back to a provider is instant. */
		var snapshotCache = {};
		/** The client locale service, read for the account call's UI language. */
		var localeService = null;

		/** Query terms that tell the Host which client language and UTC offset called. */
		function clientContextQuery() {
			var terms = [];
			try {
				var snapshot =
					localeService !== null && typeof localeService.getSnapshot === "function" ? localeService.getSnapshot() : null;
				if (snapshot !== null && typeof snapshot === "object" && typeof snapshot.active === "string" && snapshot.active.length > 0) {
					terms.push("locale=" + encodeURIComponent(snapshot.active));
				}
			} catch (error) {
				// A missing locale service leaves the Host's own fallback in place.
			}
			terms.push("tz=" + String(-new Date().getTimezoneOffset() * 60));
			return terms.join("&");
		}

		function loadSnapshot(providerId, force) {
			var query =
				"?provider=" +
				encodeURIComponent(providerId) +
				(force === true ? "&force=1" : "") +
				"&" +
				clientContextQuery();
			return readRoute(USAGE_ROUTE, query)
				.then(function (body) {
					if (body !== null && typeof body === "object" && body.ok === true) {
						snapshotCache[providerId] = {
							snapshot: body,
							fetchedAt: typeof body.fetchedAt === "number" ? body.fetchedAt : Date.now(),
							error: null,
							errorKey: null,
							errorParams: null,
							warning: typeof body.warning === "string" ? body.warning : null,
							warningKey: typeof body.warningKey === "string" ? body.warningKey : null,
							warningParams: body.warningParams !== null && typeof body.warningParams === "object" ? body.warningParams : null,
						};
						return snapshotCache[providerId];
					}
					var message =
						body !== null && typeof body === "object" && typeof body.error === "string"
							? body.error
							: "";
					var key = body !== null && typeof body === "object" && typeof body.errorKey === "string" ? body.errorKey : "errGenericRead";
					var params = body !== null && typeof body === "object" && body.errorParams !== null && typeof body.errorParams === "object" ? body.errorParams : null;
					return failed(providerId, message, body !== null && typeof body === "object" && body.invalidate === true, key, params);
				})
				.catch(function (error) {
					var detail = error !== null && error !== undefined && typeof error.message === "string" ? error.message : String(error);
					return failed(
						providerId,
						detail,
						false,
						"errNetwork",
						{ detail: detail },
					);
				});
		}

		/** Record a failure. Transient failures keep the last good snapshot; an
		 * invalidating failure (signed out, credential rejected) drops it. */
		function failed(providerId, message, invalidate, key, params) {
			var previous = invalidate === true ? undefined : snapshotCache[providerId];
			snapshotCache[providerId] = {
				snapshot: previous === undefined ? null : previous.snapshot,
				fetchedAt: previous === undefined ? 0 : previous.fetchedAt,
				error: message,
				errorKey: typeof key === "string" ? key : null,
				errorParams: params !== null && typeof params === "object" ? params : null,
				warning: null,
				warningKey: null,
				warningParams: null,
			};
			return snapshotCache[providerId];
		}

		/** The provider id of a directory snapshot, or null while it is unresolved. */
		function providerOf(state) {
			// `current` keeps the saved selection even after its provider left the
			// catalog; only a routable selection is the provider the session uses.
			if (state === null || state === undefined || state.routable === false || state.routable === null) return null;
			var current = state !== null && state !== undefined ? state.current : null;
			if (current === null || current === undefined || typeof current !== "object") return null;
			return typeof current.provider === "string" && current.provider.length > 0 ? current.provider : null;
		}

		/**
		 * The store the chip subscribes to when the slot injected none. Its
		 * `getSnapshot` returns a constant so `useSyncExternalStore` never sees a
		 * fresh value and re-renders forever, and the hook call stays
		 * unconditional — a conditional hook would break the moment the slot
		 * supplied a face on one render and not the next.
		 */
		var EMPTY_SELECTION_STORE = {
			subscribe: function () {
				return function () {};
			},
			getSnapshot: function () {
				return null;
			},
		};

		/** Subscribe to a session's model directory — the shared model-selection
		 * store. The third argument is only ever used by a server renderer; the
		 * browser mount never calls it, and it is what lets the chip be rendered
		 * under test.
		 */
		function useSelection(store) {
			var subscribe = useCallback(
				function (notify) {
					return store.subscribe(notify);
				},
				[store],
			);
			var getSnapshot = useCallback(
				function () {
					return store.getSnapshot();
				},
				[store],
			);
			return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
		}

		/** The host's adapted-provider list, or null while unknown. */
		function useAdaptedProviders() {
			var pair = useState(adaptedCache.ids);
			var ids = pair[0];
			var setIds = pair[1];
			useEffect(
				function () {
					var cancelled = false;
					var retry = null;
					function attempt(refresh) {
						if (cancelled) return;
						void loadAdapted(refresh).then(function (list) {
							if (cancelled) return;
							if (list !== null) {
								setIds(list);
								return;
							}
							if (retry === null) {
								retry = later(function () {
									retry = null;
									attempt(false);
								}, ADAPTED_RETRY_MS);
							}
						});
					}
					attempt(false);
					var beat = every(function () {
						attempt(true);
					}, ADAPTED_REFRESH_MS);
					return function () {
						cancelled = true;
						if (beat !== null && typeof window.clearInterval === "function") window.clearInterval(beat);
						if (retry !== null && typeof window.clearTimeout === "function") window.clearTimeout(retry);
					};
				},
				[],
			);
			return ids;
		}

		/** Open quota views listen here: a saved threshold is re-applied by the Host
		 * on the next snapshot answer, so the chip must ask again immediately.
		 */
		var quotaRefreshListeners = new Set();

		function subscribeQuotaRefresh(listener) {
			quotaRefreshListeners.add(listener);
			return function () {
				quotaRefreshListeners.delete(listener);
			};
		}

		function notifyQuotaRefresh() {
			quotaRefreshListeners.forEach(function (listener) {
				listener();
			});
		}

		/** The active provider's snapshot, keyed by provider so a switch never
		 * renders one vendor's numbers under another vendor's name.
		 */
		function useProviderQuota(providerId) {
			var pair = useState({ provider: null, entry: null });
			var state = pair[0];
			var setState = pair[1];
			var refresh = useCallback(
				function (force) {
					if (providerId === null) return Promise.resolve(null);
					return loadSnapshot(providerId, force).then(
						function (next) {
							setState({ provider: providerId, entry: next });
							return next;
						},
						function () {
							return null;
						},
					);
				},
				[providerId],
			);
			useEffect(
				function () {
					if (providerId === null) {
						setState({ provider: null, entry: null });
						return undefined;
					}
					setState({ provider: providerId, entry: snapshotCache[providerId] ?? null });
					var cancelled = false;
					void loadSnapshot(providerId, false).then(function (next) {
						if (!cancelled) setState({ provider: providerId, entry: next });
					}, function () {});
					return function () {
						cancelled = true;
					};
				},
				[providerId],
			);
			useEffect(
				function () {
					if (providerId === null) return undefined;
					return subscribeQuotaRefresh(function () {
						void refresh(false);
					});
				},
				[providerId, refresh],
			);
			return { entry: state.provider === providerId ? state.entry : null, refresh: refresh };
		}

		/** The window the ring shows: the adapter's primary, else the first one. */
		function heroOf(snapshot) {
			var windows = snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.windows) ? snapshot.windows : null;
			if (windows === null || windows.length === 0) return null;
			for (var index = 0; index < windows.length; index++) {
				if (windows[index].key === snapshot.primary) return windows[index];
			}
			return windows[0];
		}

		/** Every window except the hero, in the adapter's order. */
		function restOf(snapshot) {
			var windows = snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.windows) ? snapshot.windows : null;
			if (windows === null || windows.length === 0) return [];
			var hero = heroOf(snapshot);
			var rest = [];
			for (var index = 0; index < windows.length; index++) {
				if (windows[index] !== hero) rest.push(windows[index]);
			}
			return rest;
		}

		/** Whether a window carries a percentage, and so can be drawn as a meter. */
		function isMeasured(window) {
			return (
				window !== null &&
				window !== undefined &&
				typeof window.remaining === "number" &&
				isFinite(window.remaining)
			);
		}

		/** The cut points the host last published, for the card that shows them. The
		 * shipped pair stands in only for the moment before the first answer lands. */
		function thresholdsOf(value) {
			var number = function (name, fallback) {
				return value !== null && typeof value === "object" && typeof value[name] === "number" && isFinite(value[name])
					? value[name]
					: fallback;
			};
			return {
				warn: number("warn", 30),
				danger: number("danger", 10),
				warnValue: number("warnValue", 0),
				dangerValue: number("dangerValue", 0),
			};
		}

		/**
		 * One window's tone, as the host decided it. The host owns the decision —
		 * the cut points are its config and the amounts are its data — and it puts
		 * the answer on the window, which is what lets an amount window be warned
		 * about without the browser parsing "CNY 110.00". A window that somehow
		 * carries no tone draws neutral rather than being re-decided here.
		 */
		function toneOfWindow(window) {
			var tone = window !== null && window !== undefined && typeof window.tone === "string" ? window.tone : null;
			return tone === "ok" || tone === "warn" || tone === "danger" || tone === "unknown" ? tone : "unknown";
		}

		/** A thrown value's message, or its text when it is not an Error. */
		function textOf(error) {
			return error !== null && error !== undefined && typeof error.message === "string"
				? error.message
				: String(error);
		}

		/** This package's entry in a `listBundles()` answer, or null. */
		function installedBundle(bundles) {
			if (!Array.isArray(bundles)) return null;
			for (var index = 0; index < bundles.length; index++) {
				var bundle = bundles[index];
				if (
					bundle !== null &&
					typeof bundle === "object" &&
					bundle.name === "dsh-provider-quota"
				) {
					return bundle;
				}
			}
			return null;
		}

		/** The version of this package in a `listBundles()` answer, or null. */
		function installedVersion(bundles) {
			var bundle = installedBundle(bundles);
			return bundle !== null && typeof bundle.version === "string" ? bundle.version : null;
		}

		/** SemVer precedence: numeric core, then prerelease identifiers (absent is newer). */
		function compareVersions(left, right) {
			function parse(value) {
				if (typeof value !== "string") return null;
				var text = value.trim().replace(/^v/i, "");
				var plus = text.indexOf("+");
				if (plus >= 0) text = text.slice(0, plus);
				var dash = text.indexOf("-");
				var core = dash >= 0 ? text.slice(0, dash) : text;
				var pre = dash >= 0 ? text.slice(dash + 1) : null;
				if (!/^\d+(?:\.\d+)*$/.test(core)) return null;
				if (pre !== null && (pre.length === 0 || !/^[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/.test(pre))) return null;
				return {
					core: core.split(".").map(function (part) {
						return parseInt(part, 10);
					}),
					pre: pre === null ? null : pre.split("."),
				};
			}
			var a = parse(left);
			var b = parse(right);
			if (a === null || b === null) return null;
			var length = Math.max(a.core.length, b.core.length);
			for (var index = 0; index < length; index++) {
				var leftPart = a.core[index] ?? 0;
				var rightPart = b.core[index] ?? 0;
				if (leftPart !== rightPart) return leftPart > rightPart ? 1 : -1;
			}
			if (a.pre === null && b.pre === null) return 0;
			if (a.pre === null) return 1;
			if (b.pre === null) return -1;
			var preLength = Math.max(a.pre.length, b.pre.length);
			for (var preIndex = 0; preIndex < preLength; preIndex++) {
				var leftId = a.pre[preIndex];
				var rightId = b.pre[preIndex];
				if (leftId === undefined) return -1;
				if (rightId === undefined) return 1;
				if (leftId === rightId) continue;
				var leftNumeric = /^\d+$/.test(leftId);
				var rightNumeric = /^\d+$/.test(rightId);
				if (leftNumeric && rightNumeric) return parseInt(leftId, 10) > parseInt(rightId, 10) ? 1 : -1;
				if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
				return leftId > rightId ? 1 : -1;
			}
			return 0;
		}

		/** Whether `remote` names a strictly newer release than `installed`. */
		function isNewer(remote, installed) {
			var order = compareVersions(remote, installed);
			return order !== null && order > 0;
		}

		/** What the check decided, as the plain object the row renders from. */
		function updateDecision(installed, remote, sha) {
			if (!isNewer(remote, installed)) {
				return { status: "current", installed: installed, remote: remote, sha: null };
			}
			return {
				status: "available",
				installed: installed,
				remote: remote,
				sha: typeof sha === "string" && sha.length > 0 ? sha : null,
			};
		}

		/** GitHub answers with base64; this is the UTF-8 text it stands for. */
		function decodeBase64(text) {
			var binary = atob(String(text).replace(/\s+/g, ""));
			var bytes = new Uint8Array(binary.length);
			for (var index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
			return new TextDecoder().decode(bytes);
		}

		/** One GitHub REST read; a non-2xx becomes a rejection carrying its status. */
		function readGithub(path) {
			return fetch(GITHUB_API + path, {
				cache: "no-store",
				headers: { accept: "application/vnd.github+json" },
			}).then(function (response) {
				if (response.ok !== true) throw new Error("GitHub " + response.status);
				return response.json();
			});
		}

		/** The `version` field of a GitHub contents answer, or null. */
		function remoteVersion(file) {
			if (file === null || typeof file !== "object" || typeof file.content !== "string") return null;
			try {
				var parsed = JSON.parse(decodeBase64(file.content));
				return parsed !== null && typeof parsed === "object" && typeof parsed.version === "string"
					? parsed.version
					: null;
			} catch (error) {
				return null;
			}
		}

		/**
		 * One `ctx.remote` answer, unwrapped to the value it carries. Every unary
		 * remote call resolves to `RemoteResult` — `{ ok: true, value }` or
		 * `{ ok: false, error }` — and never rejects for a carrier problem, so a
		 * consumer that reads the answer itself reads an object where an array or a
		 * `ChangeResult` belongs. That is how this card once asked for the bundle
		 * list and got "installed version unknown" out of every answer: the check
		 * bailed silently and no update row ever appeared.
		 *
		 * An unwrapped value passes straight through, so the same code serves a
		 * deployment whose remote face answers plainly.
		 */
		function remoteResult(answer) {
			if (answer === null || answer === undefined || typeof answer !== "object" || typeof answer.ok !== "boolean") {
				return answer;
			}
			if (answer.ok === true) return answer.value;
			throw new Error(remoteErrorText(answer.error));
		}

		/** A remote failure's own words: its code and message, never "[object Object]". */
		function remoteErrorText(error) {
			if (error === null || error === undefined) return "unknown";
			if (typeof error !== "object") return String(error);
			var code = typeof error.code === "string" && error.code.length > 0 ? error.code : null;
			var message =
				typeof error.message === "string" && error.message.length > 0
					? error.message
					: typeof error.diagnostic === "string" && error.diagnostic.length > 0
						? error.diagnostic
						: null;
			if (code === null) return message === null ? String(error) : message;
			return message === null ? code : code + ": " + message;
		}

		/** Why an install result failed, or null when it did not. */
		function updateFailure(answer) {
			if (answer === null || answer === undefined || typeof answer !== "object") return "no result";
			// The answer first, then the install's own result inside it: a refused
			// call is a failed update before any `ChangeResult` exists.
			if (typeof answer.ok === "boolean") {
				if (answer.ok !== true) return remoteErrorText(answer.error);
				return updateFailure(answer.value);
			}
			// A `PluginUpdateResult` carries the last step's `ChangeResult` inside
			// `result`; success is the inner result's application.
			if (answer.result !== null && answer.result !== undefined && typeof answer.result === "object") {
				var inner = updateFailure(answer.result);
				if (inner !== null) return inner;
				if (answer.restore !== null && answer.restore !== undefined && typeof answer.restore === "object") {
					var restored = updateFailure(answer.restore);
					if (restored !== null) return "restore failed: " + restored;
				}
				return null;
			}
			if (answer.application === "failed" || answer.application === "cancelled") {
				return answer.error === null || answer.error === undefined
					? answer.application
					: remoteErrorText(answer.error);
			}
			var run = answer.packageResult;
			if (run !== null && run !== undefined && run.exitCode !== 0) {
				return typeof run.output === "string" && run.output.length > 0 ? run.output : "exit " + run.exitCode;
			}
			return null;
		}

		/** The finished-update notice this tab is still holding, or null. */
		function readUpdateNotice() {
			try {
				var raw = window.sessionStorage.getItem(UPDATE_NOTICE_KEY);
				if (raw === null) return null;
				var parsed = JSON.parse(raw);
				return parsed !== null && typeof parsed === "object" && typeof parsed.version === "string" ? parsed : null;
			} catch (error) {
				return null;
			}
		}

		/** Remember a finished update so the automatic client reload still shows it. */
		function writeUpdateNotice(notice) {
			try {
				window.sessionStorage.setItem(UPDATE_NOTICE_KEY, JSON.stringify(notice));
			} catch (error) {
				// A browser that refuses storage loses the notice, not the update.
			}
		}

		/** Forget the notice once the reader has acknowledged it. */
		function clearUpdateNotice() {
			try {
				window.sessionStorage.removeItem(UPDATE_NOTICE_KEY);
			} catch (error) {
				// Nothing to clear when storage is unavailable.
			}
		}

		function pad2(value) {
			return value < 10 ? "0" + value : String(value);
		}

		/** Local wall-clock time, for the absolute half of a reset label. */
		function clockText(at) {
			var date = new Date(at);
			if (isNaN(date.getTime())) return "";
			return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
		}

		function absoluteText(at, t) {
			var date = new Date(at);
			if (isNaN(date.getTime())) return "";
			return t("dateAt", {
				month: String(date.getMonth() + 1),
				day: String(date.getDate()),
				time: clockText(at),
			});
		}

		/**
		 * "2 小时后重置（10月12日 08:00）" — the magnitude and the absolute stamp,
		 * both through the dictionary, so an English shell reads
		 * "Resets in 2 h (10/12 08:00)".
		 */
		function resetText(iso, t) {
			var translate = typeof t === "function" ? t : tOf(null);
			if (typeof iso !== "string") return translate("resetUnknown");
			var at = Date.parse(iso);
			if (!isFinite(at)) return translate("resetUnknown");
			var delta = at - Date.now();
			if (delta <= 0) return translate("resetSoon");
			var minutes = Math.round(delta / 60000);
			var phrase;
			if (minutes < 1) phrase = translate("resetSoon");
			else if (minutes < 60) phrase = translate("resetMinutes", { n: String(minutes) });
			else if (minutes < 60 * 48) phrase = translate("resetHours", { n: String(Math.round(minutes / 60)) });
			else phrase = translate("resetDays", { n: String(Math.round(minutes / (60 * 24))) });
			var absolute = absoluteText(at, translate);
			return absolute.length > 0 ? translate("resetAt", { phrase: phrase, absolute: absolute }) : phrase;
		}

		/**
		 * The ring. `fraction` is remaining quota, so a full ring means the whole
		 * window is still available and it depletes as the window is spent.
		 */
		function Ring(props) {
			var size = props.size || 20;
			var stroke = props.stroke === undefined ? RING_STROKE.chip : props.stroke;
			var radius = (size - stroke) / 2;
			var circumference = 2 * Math.PI * radius;
			var raw = typeof props.fraction === "number" && isFinite(props.fraction) ? props.fraction : 0;
			var fraction = Math.min(1, Math.max(0, raw));
			return h(
				"svg",
				{
					className: "dsog-ring",
					width: size,
					height: size,
					viewBox: "0 0 " + size + " " + size,
					"aria-hidden": "true",
				},
				h("circle", {
					className: "dsog-ring-track",
					cx: size / 2,
					cy: size / 2,
					r: radius,
					fill: "none",
					strokeWidth: stroke,
					// A presentation attribute is the render-time fallback: CSS below
					// overrides it with the theme's own colors, and if the stylesheet is
					// ever absent the ring still draws in the inherited text color
					// instead of vanishing (`stroke` defaults to `none`).
					stroke: "currentColor",
					opacity: 0.25,
				}),
				h("circle", {
					className: "dsog-ring-value",
					"data-tone": props.tone || "ok",
					cx: size / 2,
					cy: size / 2,
					r: radius,
					fill: "none",
					strokeWidth: stroke,
					stroke: "currentColor",
					strokeLinecap: "round",
					strokeDasharray: circumference,
					strokeDashoffset: circumference * (1 - fraction),
					transform: "rotate(-90 " + size / 2 + " " + size / 2 + ")",
				}),
			);
		}

		/** The bar: only the fill colors come from the theme — green, amber, red. */
		function Bar(props) {
			var raw = typeof props.fraction === "number" && isFinite(props.fraction) ? props.fraction : 0;
			var percent = Math.min(100, Math.max(0, raw * 100));
			return h(
				"div",
				{
					className: "dsog-bar",
					role: "progressbar",
					"aria-valuemin": 0,
					"aria-valuemax": 100,
					"aria-valuenow": Math.round(percent),
					"aria-label": props.label,
				},
				h("div", { className: "dsog-bar-fill", "data-tone": props.tone || "ok", style: { width: percent + "%" } }),
			);
		}

		/** A stroked glyph at the size the call site asks for. */
		function glyph(name, size, paths) {
			return h(
				"svg",
				{
					className: "dsog-icon dsog-icon-" + name,
					width: size,
					height: size,
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: 1.7,
					strokeLinecap: "round",
					strokeLinejoin: "round",
					"aria-hidden": "true",
				},
				paths.map(function (d, index) {
					return h("path", { key: index, d: d });
				}),
			);
		}

		function IconRefresh(props) {
			return glyph("refresh", props.size || 16, ["M20 12a8 8 0 1 1-2.35-5.65", "M20 4v4h-4"]);
		}

		function IconClose(props) {
			return glyph("close", props.size || 16, ["M6 6l12 12", "M18 6L6 18"]);
		}

		/** The balance indicator: a wallet, drawn when no percentage exists. */
		function IconWallet(props) {
			return glyph("wallet", props.size || 16, ["M3 7.5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 7.5V6a2 2 0 0 1 2-2h11", "M16 12.5h2"]);
		}

		/** One icon action in the panel header. */
		function ActionButton(props) {
			var glyphNode = props.icon === undefined || props.icon === null ? null : h(props.icon, { size: 16 });
			return h(
				"button",
				{
					type: "button",
					className: "dsog-icon-button",
					onClick: props.onClick,
					title: props.label,
					"aria-label": props.label,
				},
				glyphNode,
			);
		}

		/** Read-only capsule badge. */
		function badge(text) {
			return h("span", { className: "dsog-tag" }, text);
		}

		/** The status mark beside the panel title. */
		function statusDot(tone) {
			return h("span", { className: "dsog-dot", "data-tone": tone, "aria-hidden": "true" });
		}

		/**
		 * Anchor a panel above its button, clamped to the viewport, re-measured on
		 * scroll and resize. The panel starts hidden because a popover is
		 * `display:none` until it is shown, so the measurement runs again on the
		 * next frame — by then the popover is in the top layer and has a size.
		 */
		function useAnchoredPosition(options) {
			var open = options.open;
			var anchorRef = options.anchorRef;
			var panelRef = options.panelRef;
			var gap = options.gap === undefined ? 8 : options.gap;
			var margin = options.margin === undefined ? 8 : options.margin;
			var pair = useState(null);
			var position = pair[0];
			var setPosition = pair[1];
			useEffect(
				function () {
					if (open !== true) {
						setPosition(null);
						return undefined;
					}
					function update() {
						var anchor = anchorRef.current;
						if (anchor === null || anchor === undefined) return;
						var rect = anchor.getBoundingClientRect();
						var panel = panelRef.current;
						var width = panel !== null && panel !== undefined ? panel.offsetWidth : 0;
						var height = panel !== null && panel !== undefined ? panel.offsetHeight : 0;
						var left = rect.left;
						var top = rect.top - gap - height;
						if (width > 0) {
							left = Math.min(Math.max(left, margin), Math.max(margin, window.innerWidth - width - margin));
						}
						if (height > 0) {
							top = Math.min(Math.max(top, margin), Math.max(margin, window.innerHeight - height - margin));
						}
						setPosition({ left: left, top: top });
					}
					update();
					var frame = window.requestAnimationFrame(update);
					window.addEventListener("scroll", update, true);
					window.addEventListener("resize", update);
					return function () {
						window.cancelAnimationFrame(frame);
						window.removeEventListener("scroll", update, true);
						window.removeEventListener("resize", update);
					};
				},
				[anchorRef, gap, margin, open, panelRef],
			);
			return position;
		}

		/** Close the panel when a pointer lands outside both the chip and it. */
		function useDismissOnOutsidePointer(anchorRef, open, setOpen, panelRef) {
			useEffect(
				function () {
					if (open !== true) return undefined;
					function onPointerDown(event) {
						var target = event.target;
						if (!(target instanceof Node)) return;
						var anchor = anchorRef.current;
						var panel = panelRef.current;
						if (anchor !== null && anchor !== undefined && anchor.contains(target)) return;
						if (panel !== null && panel !== undefined && panel.contains(target)) return;
						setOpen(false);
					}
					document.addEventListener("pointerdown", onPointerDown);
					return function () {
						document.removeEventListener("pointerdown", onPointerDown);
					};
				},
				[anchorRef, open, panelRef, setOpen],
			);
		}

		/** One measured window as a labelled row with a bar. */
		function MeasuredRow(props) {
			var item = props.item;
			var t = tOf(props);
			var tone = toneOfWindow(item);
			var label = windowLabelOf(item, t);
			return h(
				"div",
				{ className: "dsog-row" },
				h(
					"div",
					{ className: "dsog-row-head" },
					h("span", { className: "dsog-row-label" }, label),
					h(
						"span",
						{ className: "dsog-row-figures" },
						h("span", { className: "dsog-row-remaining", "data-tone": tone }, t("remainingPercent", { percent: item.remaining })),
						h("span", { className: "dsog-row-used" }, t("usedPercent", { percent: item.used })),
					),
				),
				h(Bar, {
					fraction: item.remaining / 100,
					tone: tone,
					label: t("barLabel", { label: label, percent: item.remaining }),
				}),
				h("div", { className: "dsog-row-foot" }, resetText(item.resetsAt, t)),
			);
		}

		/** One value-only window — a balance — as a labelled row. */
		function ValuedRow(props) {
			var item = props.item;
			var t = tOf(props);
			var tone = toneOfWindow(item);
			var hint = windowHintOf(item, t);
			return h(
				"div",
				{ className: "dsog-row" },
				h(
					"div",
					{ className: "dsog-row-head" },
					h("span", { className: "dsog-row-label" }, windowLabelOf(item, t)),
					h(
						"span",
						{ className: "dsog-row-figures" },
						h("span", { className: "dsog-row-value", "data-tone": tone }, item.value === null || item.value === undefined ? "—" : item.value),
					),
				),
				hint === null || hint === undefined
					? null
					: h("div", { className: "dsog-row-foot" }, hint),
			);
		}

		function WindowRow(props) {
			return isMeasured(props.item) ? h(MeasuredRow, props) : h(ValuedRow, props);
		}

		function Panel(props) {
			var t = tOf(props);
			var entry = props.entry;
			var position = props.position;
			var onRefresh = props.onRefresh;
			var onClose = props.onClose;
			var busyPair = useState(false);
			var busy = busyPair[0];
			var setBusy = busyPair[1];

			var snapshot = entry === null || entry === undefined ? null : entry.snapshot;
			var hero = heroOf(snapshot);
			var rest = restOf(snapshot);
			var heroTone = hero === null ? "unknown" : toneOfWindow(hero);

			var style = { visibility: position === null || position === undefined ? "hidden" : "visible" };
			if (position !== null && position !== undefined) {
				style.left = position.left + "px";
				style.top = position.top + "px";
			}

			var title = providerLabelOf(snapshot, t) || props.provider;
			var badgeText = hero === null ? null : isMeasured(hero) ? t("badgePlan") : t("badgeBalance");

			var children = [];
			children.push(
				h(
					"div",
					{ className: "dsog-header", key: "header" },
					h(
						"div",
						{ className: "dsog-header-text" },
						statusDot(heroTone),
						h("span", { className: "dsog-title" }, title),
						badgeText === null ? null : badge(badgeText),
					),
					h(
						"div",
						{ className: "dsog-actions" },
						h(ActionButton, {
							key: "refresh",
							label: t("refresh"),
							icon: IconRefresh,
							onClick: function () {
								if (busy) return;
								setBusy(true);
								Promise.resolve(onRefresh(true)).then(
									function () {
										setBusy(false);
									},
									function () {
										setBusy(false);
									},
								);
							},
						}),
						h(ActionButton, { key: "close", label: t("close"), icon: IconClose, onClick: onClose }),
					),
				),
			);

			if (hero !== null && isMeasured(hero)) {
				children.push(
					h(
						"div",
						{ className: "dsog-hero", key: "hero" },
						h(
							"div",
							{ className: "dsog-hero-ring" },
							h(Ring, { size: 76, stroke: RING_STROKE.hero, fraction: hero.remaining / 100, tone: heroTone }),
							h("span", { className: "dsog-hero-percent", "data-tone": heroTone }, hero.remaining + "%"),
						),
						h(
							"div",
							{ className: "dsog-hero-text" },
							h("div", { className: "dsog-hero-title" }, windowLabelOf(hero, t)),
							h("div", { className: "dsog-hero-sub" }, t("remainingQuota")),
							h("div", { className: "dsog-hero-meta" }, t("usedPercent", { percent: hero.used })),
							h("div", { className: "dsog-hero-meta dsog-muted" }, resetText(hero.resetsAt, t)),
						),
					),
				);
			} else if (hero !== null) {
				children.push(
					h(
						"div",
						{ className: "dsog-hero", key: "hero" },
						h(
							"div",
							{ className: "dsog-hero-text" },
							h("div", { className: "dsog-hero-sub" }, windowLabelOf(hero, t)),
							h("div", { className: "dsog-hero-value", "data-tone": heroTone }, hero.value === null || hero.value === undefined ? "—" : hero.value),
							(function () {
								var hint = windowHintOf(hero, t);
								return hint === null || hint === undefined
									? null
									: h("div", { className: "dsog-hero-meta dsog-muted" }, hint);
							})(),
						),
					),
				);
			} else if (entry === null || entry === undefined || entry.error === null) {
				children.push(h("div", { className: "dsog-notice", key: "loading" }, t("loading")));
			}

			for (var index = 0; index < rest.length; index++) {
				children.push(h(WindowRow, { key: rest[index].key, item: rest[index], t: props.t }));
			}

			if (entry !== null && entry !== undefined && entry.error !== null) {
				children.push(
					h("div", { className: "dsog-notice", key: "error", "data-tone": "danger" }, failureTextOf(entry, "error", t)),
				);
			} else if (entry !== null && entry !== undefined && entry.warning !== null) {
				children.push(
					h("div", { className: "dsog-notice", key: "warning", "data-tone": "warn" }, failureTextOf(entry, "warning", t)),
				);
			}

			var fetchedAt = entry === null || entry === undefined ? 0 : entry.fetchedAt;
			children.push(
				h(
					"div",
					{ className: "dsog-footer", key: "footer" },
					h("span", null, fetchedAt > 0 ? t("updatedAt", { time: clockText(fetchedAt) }) : t("neverFetched")),
					h("span", null, snapshot === null ? t("waitingData") : t("autoRefresh", { n: String(POLL_MS / 60000) })),
				),
			);

			// A manual popover: the top layer lifts it out of the composer row's
			// clipping without a portal, and this component keeps owning Escape and
			// outside-pointer dismissal.
			return h(
				"div",
				{
					ref: props.panelRef,
					className: "dsog-panel",
					popover: "manual",
					role: "dialog",
					"aria-label": t("quotaAria", { name: title }),
					style: style,
				},
				children,
			);
		}

		/**
		 * The composer chip. It renders only while the session's active provider is
		 * one this host can measure: an unadapted provider leaves the cell empty
		 * rather than showing another vendor's numbers.
		 */
		function ProviderQuotaChip(props) {
			var t = tOf(props);
			var store = props.directory;
			var load = props.load;
			// Unconditional, so the hook order never depends on what the slot injected.
			var selection = useSelection(store === undefined || store === null ? EMPTY_SELECTION_STORE : store);
			var providerId = providerOf(selection);
			var adapted = useAdaptedProviders();
			var supported = providerId !== null && adapted !== null && adapted.includes(providerId);
			var quota = useProviderQuota(supported ? providerId : null);
			var entry = quota.entry;
			var refresh = quota.refresh;

			var openPair = useState(false);
			var open = openPair[0];
			var setOpen = openPair[1];
			var anchorRef = useRef(null);
			var panelRef = useRef(null);
			var position = useAnchoredPosition({ open: open, anchorRef: anchorRef, panelRef: panelRef, gap: 8, margin: 8 });
			useDismissOnOutsidePointer(anchorRef, open, setOpen, panelRef);

			// Show the popover once it is mounted; unmounting it (open -> false) takes
			// it out of the top layer again, so no hidePopover call is needed.
			useEffect(
				function () {
					if (open !== true) return undefined;
					var node = panelRef.current;
					if (node === null || node === undefined || typeof node.showPopover !== "function") return undefined;
					try {
						if (node.matches(":popover-open") !== true) node.showPopover();
					} catch (error) {
						// An older shell keeps the panel in flow, where the CSS box above
						// still paints it; only the clipping escape is lost.
					}
					return undefined;
				},
				[open],
			);

			// The directory resolves lazily; ask once so `current` becomes populated.
			useEffect(
				function () {
					if (providerId === null && typeof load === "function") load();
				},
				[providerId, load],
			);

			useEffect(
				function () {
					if (!supported) return undefined;
					var timer = window.setInterval(function () {
						refresh(false);
					}, POLL_MS);
					return function () {
						window.clearInterval(timer);
					};
				},
				[supported, refresh],
			);

			// A switch closes the panel: its numbers belong to the previous provider.
			useEffect(
				function () {
					setOpen(false);
				},
				[providerId],
			);

			useEffect(
				function () {
					if (open !== true) return undefined;
					refresh(false);
					function onKeyDown(event) {
						if (event.key === "Escape") setOpen(false);
					}
					document.addEventListener("keydown", onKeyDown);
					return function () {
						document.removeEventListener("keydown", onKeyDown);
					};
				},
				[open, refresh],
			);

			if (!supported) return null;

			var snapshot = entry === null || entry === undefined ? null : entry.snapshot;
			var hero = heroOf(snapshot);
			var measured = isMeasured(hero);
			var tone = hero === null ? "unknown" : toneOfWindow(hero);
			var label = measured ? Math.round(hero.remaining) + "%" : hero !== null && hero.value ? String(hero.value) : "—";
			var name = snapshot === null ? (providerId ?? "") : (providerLabelOf(snapshot, t) || providerId);
			var title;
			if (snapshot === null) {
				title = t("chipTitlePending", { name: name });
			} else if (measured) {
				title = t("chipTitleMeasured", {
					name: name,
					window: windowLabelOf(hero, t),
					remaining: hero.remaining,
					used: hero.used,
					reset: resetText(hero.resetsAt, t),
				});
			} else {
				title = t("chipTitleValued", { name: name, window: windowLabelOf(hero, t), value: label });
			}

			var indicator = measured
				? h(Ring, { size: 16, stroke: RING_STROKE.chip, fraction: hero.remaining / 100, tone: tone })
				: h(IconWallet, { size: 16 });

			var chip = h(
				"button",
				{
					ref: anchorRef,
					type: "button",
					className: "dsog-chip",
					"data-open": open ? "true" : "false",
					"aria-haspopup": "dialog",
					"aria-expanded": open ? "true" : "false",
					"aria-label": title,
					title: title,
					onClick: function () {
						setOpen(function (prev) {
							return !prev;
						});
					},
				},
				indicator,
				h("span", { className: "dsog-chip-label", "data-tone": tone }, label),
			);

			var panel = open
				? h(Panel, {
						panelRef: panelRef,
						position: position,
						entry: entry,
						provider: providerId,
						onRefresh: refresh,
						onClose: function () {
							setOpen(false);
						},
						t: props.t,
					})
				: null;

			return h(React.Fragment, null, h(StyleSheet, { key: "style" }), chip, panel);
		}

		/**
		 * The fields this card edits, in the order it shows them. Every one is a
		 * `volatile` field of the host's Config: DSH's form for an entry carries
		 * exactly the volatile fields, and it refuses a path edit outside them.
		 *
		 * The first four are percentage cut points, the last two are amounts: only a
		 * value window — a balance — reads the amount pair, and `0` leaves it off.
		 * `label` and `hint` are dictionary keys, so the copy stays in the tables
		 * above.
		 */
		var PAGE_FIELDS = [
			{ path: "warnRemaining", label: "fieldWarn", hint: "fieldWarnHint", min: 0, max: 100 },
			{ path: "dangerRemaining", label: "fieldDanger", hint: "fieldDangerHint", min: 0, max: 100 },
			{ path: "minIntervalMs", label: "fieldInterval", hint: "fieldIntervalHint", min: 1000, max: 3600000 },
			{ path: "timeoutMs", label: "fieldTimeout", hint: "fieldTimeoutHint", min: 1000, max: 300000 },
			{ path: "warnValue", label: "fieldWarnValue", hint: "fieldWarnValueHint", min: 0, max: 1000000000 },
			{ path: "dangerValue", label: "fieldDangerValue", hint: "fieldDangerValueHint", min: 0, max: 1000000000 },
		];

		/** How the six fields are grouped on the Settings page, in display order. */
		var PAGE_GROUPS = [
			{ key: "thresholds", label: "groupThresholds", fields: ["warnRemaining", "dangerRemaining", "warnValue", "dangerValue"] },
			{ key: "reading", label: "groupReading", fields: ["minIntervalMs", "timeoutMs"] },
		];

		/** Where a field's value comes from when the settings page has no form: the
		 * host's own thresholds, keyed by the field they belong to. */
		function fallbackValue(field, limits) {
			if (field.path === "warnRemaining") return limits.warn;
			if (field.path === "dangerRemaining") return limits.danger;
			if (field.path === "warnValue" || field.path === "dangerValue") {
				var value = field.path === "warnValue" ? limits.warnValue : limits.dangerValue;
				return value > 0 ? value : null;
			}
			return null;
		}

		/** One field's draft text, parsed into the value the Host accepts, or why
		 * not — the reason is a dictionary key plus its own parameters. */
		function parseField(field, raw) {
			var text = typeof raw === "string" ? raw.trim() : raw;
			if (text === "" || text === null || text === undefined) return { value: undefined, error: "errRequired", params: null };
			var value = Number(text);
			if (!isFinite(value)) return { value: undefined, error: "errNumber", params: null };
			if (Math.round(value) !== value) return { value: undefined, error: "errInteger", params: null };
			if (value < field.min || value > field.max) {
				return { value: undefined, error: "errRange", params: { min: field.min, max: field.max } };
			}
			return { value: value, error: null, params: null };
		}

		/** The Settings section id and the prefix that keeps its field hints unique. */
		var SETTINGS_ID = "provider-quota";
		/** The bundle row's configuration seat: `<package>#<row id>`. */
		var ROW_CONFIG_KEY = "dsh-provider-quota#provider-quota";
		var settingsSeq = 0;

		/**
		 * The plugin manager's remote face, wired by `apply` when the deployment
		 * composes one. Null means the update row never appears, so the dependency
		 * stays optional.
		 */
		var updaterFace = null;

		/** The update state before the first check, and the smoke test's seam into it. */
		var IDLE_UPDATE = {
			status: "idle",
			installed: null,
			remote: null,
			sha: null,
			busy: false,
			error: null,
			checkError: null,
			checkUnreadable: false,
			notice: null,
		};
		var updateSeam = null;

		/** One delayed call, when this shell keeps timers at all. */
		function later(callback, delayMs) {
			if (typeof window.setTimeout !== "function") return null;
			return window.setTimeout(callback, delayMs);
		}

		/** One repeated call, on the same terms as `later`. */
		function every(callback, delayMs) {
			if (typeof window.setInterval !== "function") return null;
			return window.setInterval(callback, delayMs);
		}

		/** Listen for one event, when the shell emits events at all. */
		function listen(target, name, handler) {
			if (target === null || target === undefined || typeof target.addEventListener !== "function") return;
			target.addEventListener(name, handler);
		}

		/** The other half of `listen`. */
		function unlisten(target, name, handler) {
			if (target === null || target === undefined || typeof target.removeEventListener !== "function") return;
			target.removeEventListener(name, handler);
		}

		/**
		 * One version check, as the state fields it produces. The installed version
		 * comes from the profile's own bundle list and the published version from
		 * the repository's `package.json`; only a newer release costs the third
		 * read, the commit that makes the install an update.
		 *
		 * A remote face answers `RemoteResult`, so the bundle list is the value
		 * inside the answer. Reading the answer itself is how this check once
		 * decided "installed version unknown" in every deployment and drew no row
		 * at all, and why neither half of the comparison is optional here: a
		 * comparison that cannot be made is an error, never "no update".
		 *
		 * It resolves with the verdict either way — a carrier failure and an
		 * unreadable answer are both `status: "error"` — so the card's effect is
		 * the only place that decides what to do about one.
		 *
		 * @param manager - the plugin manager remote face, or null.
		 * @returns a promise of the fields to merge, or null with no manager.
		 */
		function runUpdateCheck(manager) {
			if (manager === null || manager === undefined) return Promise.resolve(null);
			return Promise.all([
				Promise.resolve(manager.listBundles()).then(remoteResult),
				readGithub("/contents/package.json?ref=" + BRANCH),
			])
				.then(function (results) {
					var bundle = installedBundle(results[0]);
					var installed = bundle !== null && typeof bundle.version === "string" ? bundle.version : null;
					var remote = remoteVersion(results[1]);
					if (installed === null || remote === null) {
						return { status: "error", error: null, unreadable: true };
					}
					if (!isNewer(remote, installed)) {
						return Object.assign(updateDecision(installed, remote, null), { status: "current" });
					}
					var updateKind = bundle.update === "git" || bundle.update === "registry" ? bundle.update : null;
					if (updateKind === null) {
						return Object.assign(updateDecision(installed, remote, null), { updatable: false, updateKind: null });
					}
					return readGithub("/commits/" + BRANCH).then(function (commit) {
						var sha =
							commit !== null &&
							typeof commit === "object" &&
							typeof commit.sha === "string" &&
							/^[0-9a-f]{40}$/i.test(commit.sha)
								? commit.sha
								: null;
						if (sha === null) {
							return { status: "error", error: "GitHub commit answer has no full 40-character sha", unreadable: false };
						}
						return Object.assign(updateDecision(installed, remote, sha), { updatable: true, updateKind: updateKind });
					});
				})
				.catch(function (error) {
					return { status: "error", error: textOf(error), unreadable: false };
				});
		}

		/**
		 * The update check. It reads the installed version from the profile's own
		 * bundle list and the published version from GitHub, and it offers the
		 * install only when the second is newer. Nothing here is a user action: the
		 * card asks on mount, again when the reader comes back to the tab, and on a
		 * slow beat while the tab stays open, so a release shows up on its own.
		 *
		 * Two answers are worth showing, and one is not. A newer release draws the
		 * row; an install that is already up to date draws nothing. An answer
		 * neither side could give — offline, rate limited, a private repository, a
		 * bundle list without a version — draws a muted line in the body instead of
		 * passing for "no update", which is the difference this card got wrong.
		 *
		 * @param manager - the plugin manager remote face, or null.
		 * @returns the state the row renders from, plus `install` and `dismiss`.
		 */
		function useUpdateCheck(manager) {
			var pair = useState(updateSeam === null ? IDLE_UPDATE : updateSeam);
			var state = pair[0];
			var setState = pair[1];
			var retryRef = useRef(null);
			var retriedRef = useRef(false);
			var update = useCallback(function (fields) {
				setState(function (previous) {
					return Object.assign({}, previous, fields);
				});
			}, []);

			/**
			 * A check is starting. The last check's complaint goes; its verdict
			 * stays. Only the first check of a mount has nothing to keep — a
			 * re-check must not blink the row off the card, or a reader clicking
			 * in that window clicks nothing.
			 */
			var begin = useCallback(function () {
				setState(function (previous) {
					var next = Object.assign({}, previous, { checkError: null, checkUnreadable: false });
					if (previous.status === "idle" || previous.status === "checking") next.status = "checking";
					return next;
				});
			}, []);

			/**
			 * One check's verdict. A verdict that could not be reached does not get
			 * to withdraw what the card already knows: a row on screen is a fact,
			 * and this is a check nobody asked for. Its complaint is kept for the
			 * body line instead, and only a card with nothing to show says so in
			 * the open — never in the header.
			 */
			var settle = useCallback(function (next) {
				if (next === null) return;
				setState(function (previous) {
					if (next.status === "error") {
						var kept = Object.assign({}, previous, {
							checkError: next.error,
							checkUnreadable: next.unreadable === true,
						});
						if (previous.status === "available" || previous.status === "updated") return kept;
						return Object.assign(kept, { status: "error" });
					}
					return Object.assign({}, previous, next, { checkError: null, checkUnreadable: false });
				});
			}, []);

			var check = useCallback(
				function () {
					if (manager === null || manager === undefined) return Promise.resolve(null);
					begin();
					return runUpdateCheck(manager).then(function (next) {
						settle(next);
						return next === null ? null : next.status;
					});
				},
				[begin, manager, settle],
			);

			useEffect(
				function () {
					// Only this effect's own attempt is live: a promise that lands
					// after unmount must not arm a timer nothing will ever clear.
					var live = true;
					var stamps = [];
					var last = 0;
					/** Whether the hour's budget has room for one more check. */
					function affordable(now) {
						var recent = 0;
						for (var index = 0; index < stamps.length; index++) {
							if (now - stamps[index] < 3600000) recent += 1;
						}
						return recent < CHECKS_PER_HOUR;
					}
					function run() {
						last = Date.now();
						stamps.push(last);
						return check().then(function (status) {
							if (live !== true) return status;
							// One retry, and only the first time a check comes back
							// empty-handed: after that the tab-visit and interval
							// answers are the cadence. A retry that chained into
							// another retry would be a request a minute for as long as
							// the page stayed open — the wrong way to treat a rate
							// limit. A check that answers re-arms the allowance.
							if (status === "error" && retriedRef.current === false && affordable(Date.now())) {
								retriedRef.current = true;
								retryRef.current = later(function () {
									retryRef.current = null;
									if (live === true) run();
								}, RETRY_MS);
							} else if (status !== "error") {
								retriedRef.current = false;
							}
							return status;
						});
					}
					/** A check nobody asked for: it waits its turn and its budget. */
					function maybe() {
						var now = Date.now();
						if (now - last < RECHECK_MIN_MS) return;
						if (!affordable(now)) return;
						run();
					}
					function onReturn() {
						if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
						maybe();
					}
					run();
					var beat = every(maybe, RECHECK_MS);
					listen(document, "visibilitychange", onReturn);
					listen(window, "focus", onReturn);
					return function () {
						live = false;
						if (beat !== null && typeof window.clearInterval === "function") window.clearInterval(beat);
						if (retryRef.current !== null && typeof window.clearTimeout === "function") {
							window.clearTimeout(retryRef.current);
						}
						retryRef.current = null;
						// A fresh effect gets a fresh allowance.
						retriedRef.current = false;
						unlisten(document, "visibilitychange", onReturn);
						unlisten(window, "focus", onReturn);
					};
				},
				[check],
			);

			var install = useCallback(
				function () {
					if (
						manager === null ||
						manager === undefined ||
						typeof state.sha !== "string" ||
						state.sha.length === 0 ||
						state.busy === true ||
						state.updatable === false
					) {
						return Promise.resolve(null);
					}
					if (typeof manager.updateBundle !== "function") {
						update({ error: "The running DSH plugin manager does not offer bundle updates" });
						return Promise.resolve(null);
					}
					update({ busy: true, error: null });
					var options = state.updateKind === "registry" ? undefined : { spec: installSpecFor(state.sha) };
					return Promise.resolve(manager.updateBundle("dsh-provider-quota", state.remote, options)).then(
						function (answer) {
							var failure = updateFailure(answer);
							if (failure !== null) {
								update({ busy: false, error: failure });
								return answer;
							}
							// The result the notice reads is the one inside the answer.
							var result = remoteResult(answer);
							var change =
								result !== null && typeof result === "object" && result.result !== null && typeof result.result === "object"
									? result.result
									: result;
							// The client half reloads by itself a moment after the files
							// change, so the notice has to outlive this component.
							var notice = {
								version: state.remote,
								application:
									change !== null && typeof change.application === "string" ? change.application : "applied",
							};
							writeUpdateNotice(notice);
							update({
								busy: false,
								status: "updated",
								sha: null,
								error: null,
								checkError: null,
								checkUnreadable: false,
								notice: notice,
							});
							return answer;
						},
						function (error) {
							update({ busy: false, error: textOf(error) });
							return null;
						},
					);
				},
				[manager, state.busy, state.remote, state.sha, state.updateKind, state.updatable, update],
			);

			var dismiss = useCallback(function () {
				clearUpdateNotice();
				update({ notice: null });
			}, [update]);

			return {
				status: state.status,
				installed: state.installed,
				remote: state.remote,
				sha: state.sha,
				updatable: state.updatable !== false,
				updateKind: state.updateKind === undefined ? null : state.updateKind,
				busy: state.busy,
				error: state.error,
				checkError: state.checkError === undefined ? null : state.checkError,
				checkUnreadable: state.checkUnreadable === true,
				notice: state.notice === undefined ? null : state.notice,
				install: install,
				dismiss: dismiss,
			};
		}

		/**
		 * The row that appears whenever a newer release exists — open or collapsed.
		 * One line: what is published, which commit carries it, what is installed
		 * here. The button beside it is the only step left, because everything else
		 * about a release already happened on its own.
		 */
		function UpdateRow(props) {
			var t = tOf(props);
			var state = props.state;
			var lines = [
				h(
					"div",
					{ className: "dsog-update-title", key: "title" },
					t("updateAvailable", { version: state.remote }) +
						(state.sha === null ? "" : " → " + state.sha.slice(0, 7)) +
						" · " +
						t("updateInstalled", { version: state.installed }),
				),
			];
			if (state.error !== null) {
				lines.push(
					h(
						"div",
						{ className: "dsog-hint", "data-tone": "danger", key: "error" },
						t("updateFailed", { error: state.error }),
					),
				);
			} else if (state.updatable === false) {
				lines.push(
					h(
						"div",
						{ className: "dsog-hint", "data-tone": "warn", key: "blocked" },
						t("updateBlockedPinned"),
					),
				);
			}
			return h(
				"div",
				{ className: "dsog-update" },
				h("div", { className: "dsog-update-text" }, lines),
				state.updatable === false
					? null
					: h(
							"button",
							{
								type: "button",
								className: "dsog-button dsog-button-primary",
								disabled: state.busy === true,
								onClick: props.onInstall,
							},
							state.busy === true ? t("updating") : t("update"),
						),
			);
		}

		/** What a finished update leaves behind for the reload it triggers. */
		function UpdateNotice(props) {
			var t = tOf(props);
			return h(
				"div",
				{ className: "dsog-update" },
				h(
					"div",
					{ className: "dsog-update-text" },
					h("div", { className: "dsog-update-title" }, t("updatedTitle", { version: props.notice.version })),
					h(
						"div",
						{ className: "dsog-hint" },
						t(props.notice.application === "restart-required" ? "updateRestart" : "updateApplied"),
					),
				),
				h("button", { type: "button", className: "dsog-button", onClick: props.onDismiss }, t("dismiss")),
			);
		}

		/**
		 * The bundle page's only Plugins-page content: a release notice when there
		 * is one, otherwise a one-line pointer to the Settings section. It keeps the
		 * bundle's `plugins.bundle.config` key occupied so the Plugins page never
		 * embeds the settings section there, and its idle line keeps the host's
		 * always-rendered section from becoming an empty gap.
		 */
		function ProviderQuotaBundleNote(props) {
			var t = tOf(props);
			var update = useUpdateCheck(updaterFace);
			var noticePair = useState(readUpdateNotice());
			var storedNotice = noticePair[0];
			var setStoredNotice = noticePair[1];
			var shownNotice = update.notice !== null ? update.notice : storedNotice;
			var content = null;
			if (update.status === "available") {
				content = h(UpdateRow, { key: "update", state: update, onInstall: update.install, t: props.t });
			} else if (shownNotice !== null) {
				content = h(UpdateNotice, {
					key: "update",
					notice: shownNotice,
					onDismiss: function () {
						update.dismiss();
						setStoredNotice(null);
					},
					t: props.t,
				});
			}
			// A failed re-check must not erase a row that is already on screen, and
			// must not pass for "up to date" when there is no row either.
			var problem = null;
			if (update.checkUnreadable === true || update.checkError !== null) {
				problem = h(
					"div",
					{ className: "dsog-hint", key: "check", role: "status" },
					update.checkUnreadable === true
						? t("checkUnreadable")
						: t("checkFailed", { error: update.checkError === null ? "" : update.checkError }),
				);
			}
			return h(
				React.Fragment,
				null,
				h(StyleSheet, { key: "style" }),
				content === null && problem === null
					? h("div", { className: "dsog-hint", "data-provider-quota-moved": "true" }, t("movedHint"))
					: h("div", { className: "dsog-pd-status" }, content, problem),
			);
		}

		/**
		 * The row page in Plugins stays a pointer, never a second home for the form:
		 * occupying `plugins.row.config` stops the plugin manager from embedding the
		 * same Settings section on this row's detail page.
		 */
		function ProviderQuotaRowNote(props) {
			var t = tOf(props);
			if (props.view === "summary") return t("movedHint");
			return h(
				React.Fragment,
				null,
				h(StyleSheet, { key: "style" }),
				h("div", { className: "dsog-hint" }, t("movedHint")),
			);
		}

		/**
		 * The Settings modal's "Provider quota" page. It holds the six live fields —
		 * thresholds first, read timing second — and the host's provider diagnostic.
		 * The Host supplies `form.state` and `form.mutate`; without a writable form
		 * the controls stay disabled and the page says why.
		 */
		function ProviderQuotaSettings(props) {
			var t = tOf(props);
			var form = props.form === undefined ? null : props.form;
			var idRef = useRef(null);
			if (idRef.current === null) {
				settingsSeq += 1;
				idRef.current = "dsog-setting-" + settingsSeq + "-";
			}
			var diagPair = useState({ status: "loading", body: null, error: null });
			var diag = diagPair[0];
			var setDiag = diagPair[1];
			var draftPair = useState({});
			var draft = draftPair[0];
			var setDraft = draftPair[1];
			var savePair = useState(null);
			var saveNotice = savePair[0];
			var setSaveNotice = savePair[1];
			var busyPair = useState(false);
			var busy = busyPair[0];
			var setBusy = busyPair[1];
			var diagReadAtRef = useRef(0);

			var readDiagnostics = useCallback(function () {
				diagReadAtRef.current = Date.now();
				setDiag(function (previous) {
					return { status: "loading", body: previous.body, error: null };
				});
				return Promise.resolve(readRoute(PROVIDERS_ROUTE, null)).then(
					function (body) {
						setDiag({ status: "ready", body: body, error: null });
					},
					function (error) {
						setDiag({ status: "error", body: null, error: textOf(error) });
					},
				);
			}, []);

			// The provider list is read on mount and again whenever the reader comes
			// back to the tab, with the same short cooldown as the release check so a
			// reader flipping windows does not watch the list blink through "reading".
			useEffect(
				function () {
					readDiagnostics();
					function onReturn() {
						if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
						if (Date.now() - diagReadAtRef.current < RECHECK_MIN_MS) return;
						readDiagnostics();
					}
					listen(document, "visibilitychange", onReturn);
					listen(window, "focus", onReturn);
					return function () {
						unlisten(document, "visibilitychange", onReturn);
						unlisten(window, "focus", onReturn);
					};
				},
				[readDiagnostics],
			);

			var body = diag.body;
			var limits = thresholdsOf(body === null || body === undefined ? undefined : body.thresholds);
			var listOf = function (name) {
				var value = body !== null && typeof body === "object" ? body[name] : null;
				return Array.isArray(value) ? value : null;
			};
			// What this page will actually draw is the adapters this package has,
			// narrowed by the host to the routes it serves.
			var measured = listOf("matched");
			if (measured === null) measured = listOf("adapted");
			var state =
				form !== null && form.state !== null && form.state !== undefined && typeof form.state === "object"
					? form.state
					: null;
			var values =
				state !== null && state.value !== null && state.value !== undefined && typeof state.value === "object" && !Array.isArray(state.value)
					? state.value
					: {};
			var writable = state !== null && state.status === "ready" && state.writable === true && typeof form.mutate === "function";
			var noForm = state === null || state.status === "unavailable";
			var readOnly = state !== null && state.status === "ready" && state.writable !== true;
			var loading = state !== null && state.status === "loading";

			var bound = PAGE_FIELDS.map(function (field) {
				// Without a form every field whose value the host publishes still shows
				// it — the cut points ride the discovery answer — rather than a blank
				// box; the timing fields have no such answer and stay empty.
				var fallback = fallbackValue(field, limits);
				var current = values[field.path];
				if ((current === undefined || current === null) && fallback !== null && fallback !== undefined) {
					current = fallback;
				}
				var raw =
					draft[field.path] !== undefined
						? draft[field.path]
						: current === undefined || current === null
							? ""
							: String(current);
				return { field: field, raw: raw, parsed: parseField(field, raw), changed: draft[field.path] !== undefined };
			});

			var effective = {};
			for (var boundIndex = 0; boundIndex < bound.length; boundIndex++) {
				var boundItem = bound[boundIndex];
				effective[boundItem.field.path] =
					boundItem.parsed.error === null ? boundItem.parsed.value : values[boundItem.field.path];
			}

			var saveError = null;
			if (
				typeof effective.warnRemaining === "number" &&
				typeof effective.dangerRemaining === "number" &&
				effective.dangerRemaining > effective.warnRemaining
			) {
				saveError = t("errDangerAboveWarn");
			}
			if (
				saveError === null &&
				typeof effective.warnValue === "number" &&
				typeof effective.dangerValue === "number" &&
				effective.warnValue > 0 &&
				effective.dangerValue > effective.warnValue
			) {
				saveError = t("errValueInverted");
			}
			if (saveError === null) {
				for (var errorIndex = 0; errorIndex < bound.length; errorIndex++) {
					if (bound[errorIndex].changed && bound[errorIndex].parsed.error !== null) {
						saveError = t("errField", {
							field: t(bound[errorIndex].field.label),
							error: t(bound[errorIndex].parsed.error, bound[errorIndex].parsed.params),
						});
						break;
					}
				}
			}

			function write(ops, done) {
				setBusy(true);
				Promise.resolve(form.mutate(ops, state === null ? undefined : state.revision)).then(
					function (accepted) {
						setBusy(false);
						// A refusal keeps what the user typed: only an accepted write
						// discards the draft. The form reloads its revision, so clicking
						// Save again retries against fresh Host values.
						if (accepted !== true) {
							setSaveNotice({ tone: "danger", text: t("writeRefused") });
							return;
						}
						setDraft({});
						setSaveNotice({ tone: "ok", text: done });
						// The Host re-tones a cached snapshot from the live config, so one
						// immediate re-read repaints the composer chip and any open panel.
						notifyQuotaRefresh();
						readDiagnostics();
					},
					function (error) {
						setBusy(false);
						setSaveNotice({ tone: "danger", text: textOf(error) });
					},
				);
			}

			function save() {
				if (!writable || saveError !== null) {
					if (saveError !== null) setSaveNotice({ tone: "danger", text: saveError });
					return;
				}
				var ops = [];
				for (var index = 0; index < bound.length; index++) {
					var item = bound[index];
					if (!item.changed || item.parsed.error !== null) continue;
					if (item.parsed.value === values[item.field.path]) continue;
					ops.push({ op: "set", path: [item.field.path], value: item.parsed.value });
				}
				if (ops.length === 0) {
					setSaveNotice({ tone: "muted", text: t("noChanges") });
					return;
				}
				write(ops, t("saved"));
			}

			function restoreDefaults() {
				if (!writable) return;
				write(
					PAGE_FIELDS.map(function (field) {
						return { op: "unset", path: [field.path] };
					}),
					t("restored"),
				);
			}

			function fieldRow(item) {
				var field = item.field;
				var invalid = item.changed && item.parsed.error !== null;
				var hintId = idRef.current + field.path;
				return h(
					"label",
					{ className: "dsog-field", key: field.path },
					h(
						"span",
						{ className: "dsog-field-text" },
						h("span", { className: "dsog-field-name" }, t(field.label)),
						h(
							"span",
							{ className: "dsog-hint", id: hintId, "data-tone": invalid ? "danger" : undefined },
							invalid ? t(item.parsed.error, item.parsed.params) : t(field.hint),
						),
					),
					h("input", {
						className: "dsog-input",
						type: "number",
						inputMode: "numeric",
						step: "1",
						min: String(field.min),
						max: String(field.max),
						value: item.raw,
						"aria-invalid": invalid ? "true" : "false",
						"aria-describedby": hintId,
						disabled: !writable || busy,
						onChange: function (event) {
							var next = event.target.value;
							setDraft(function (previous) {
								var copy = Object.assign({}, previous);
								copy[field.path] = next;
								return copy;
							});
							setSaveNotice(null);
						},
					}),
				);
			}

			var measuredList =
				measured === null
					? h("span", { className: "dsog-hint" }, diag.status === "error" ? t("readFailed") : t("reading"))
					: measured.length === 0
						? h("span", { className: "dsog-hint" }, t("none"))
						: h(
								"span",
								{ className: "dsog-diag-list" },
								measured.map(function (id) {
									return h("span", { className: "dsog-pill", key: id }, id);
								}),
							);

			// A blocking reason outranks the last notice: a disabled Save button has
			// to say why it is disabled instead of waiting for a click it refuses.
			var shown = saveError !== null ? { tone: "danger", text: saveError } : saveNotice;
			var hintText = noForm ? t("noForm") : readOnly ? t("readOnly") : loading ? t("reading") : null;

			var byPath = {};
			for (var pathIndex = 0; pathIndex < bound.length; pathIndex++) {
				byPath[bound[pathIndex].field.path] = bound[pathIndex];
			}
			var groups = PAGE_GROUPS.map(function (group) {
				return h(
					"section",
					{ className: "dsog-set-group", key: group.key, "aria-label": t(group.label) },
					h("h3", { className: "dsog-set-heading" }, t(group.label)),
					h(
						"div",
						{ className: "dsog-set-card" },
						group.fields.map(function (path) {
							return fieldRow(byPath[path]);
						}),
					),
				);
			});

			var actions = h(
				"div",
				{ className: "dsog-set-actions", key: "actions" },
				h(
					"button",
					{
						type: "button",
						className: "dsog-button dsog-button-primary",
						disabled: !writable || busy || saveError !== null,
						onClick: save,
					},
					busy ? t("saving") : t("save"),
				),
				h(
					"button",
					{ type: "button", className: "dsog-button", disabled: !writable || busy, onClick: restoreDefaults },
					t("restore"),
				),
				shown === null
					? null
					: h(
							"span",
							{ className: "dsog-hint", "data-tone": shown.tone === "danger" ? "danger" : undefined, role: "status" },
							shown.text,
						),
				hintText === null ? null : h("span", { className: "dsog-hint" }, hintText),
			);

			var diagnostics = h(
				"section",
				{ className: "dsog-set-group", key: "providers", "aria-label": t("sectionProviders") },
				h("h3", { className: "dsog-set-heading" }, t("sectionProviders")),
				h(
					"div",
					{ className: "dsog-set-card dsog-set-pad" },
					measuredList,
					diag.status === "error"
						? h("div", { className: "dsog-hint", "data-tone": "danger" }, t("readFailedDetail", { error: diag.error }))
						: null,
				),
			);

			return h(
				React.Fragment,
				null,
				h(StyleSheet, { key: "style" }),
				h(
					"div",
					{ className: "dsog-settings", "data-provider-quota-settings": "true" },
					h("h2", { className: "dsog-set-title" }, t("settingsTitle")),
					groups,
					actions,
					diagnostics,
				),
			);
		}

		/**
		 * The settings-section seat renders the page, while the form behind the
		 * fields belongs to the shared `configForms` service. Subscribing here keeps
		 * every value live across a save, and a write leaves as
		 * `form.mutate(operations, expectedRevision)`.
		 */
		function settingsSectionOf(form) {
			return function QuotaSettingsSection(props) {
				// Both callbacks call the form's methods ON the form: `subscribe` and
				// `getSnapshot` read `this.store` internally, so a detached method
				// throws on the first render and the slot answers by abdicating it.
				var state = useSyncExternalStore(
					function (listener) {
						return form.subscribe(listener);
					},
					function () {
						return form.getSnapshot();
					},
				);
				return h(ProviderQuotaSettings, {
					t: props.t,
					form: {
						state: state,
						mutate: function (operations, revision) {
							return form.mutate(operations, revision);
						},
					},
				});
			};
		}

		/** Sidebar glyph for the Settings section; inherits the nav row's color. */
		function IconGauge(props) {
			return glyph("gauge", props.size || 16, ["M5.2 17a8 8 0 1 1 13.6 0", "M12 12.5l3.4-4.2"]);
		}

		async function apply(ctx) {
			// The dictionaries first: the slot kit resolves `t` from the namespace a
			// registration declares, and the entries below declare it.
			ctx.effect(
				function () {
					return ctx.locale.register(NS, DICTS);
				},
				"provider quota dictionaries",
			);
			var translate = ctx.locale.bind(NS);
			localeService = ctx.locale;

			// The update notice's one dependency: the plugin manager's remote face. It
			// is optional — a deployment without the manager loses the row and nothing
			// else — and `ctx.inject` is what keeps this plugin active when the face
			// is absent. Installing is the manager's job, never ours.
			ctx.inject(["remote.pluginManager"], function (scope) {
				var remote = scope.remote === null || scope.remote === undefined ? null : scope.remote.pluginManager;
				if (remote === null || remote === undefined) return;
				updaterFace = {
					listBundles: function () {
						return remote.listBundles();
					},
					...(typeof remote.updateBundle === "function"
						? {
								updateBundle: function (name, version, options) {
									return remote.updateBundle(name, version, options);
								},
							}
						: {}),
				};
				scope.effect(
					function () {
						return function () {
							updaterFace = null;
						};
					},
					"provider quota updater",
				);
			});

			// The model-selection service is the only source of "which provider is
			// this session on", so the cell is registered under the same wait.
			ctx.inject(["slots", "modelDirectories"], function (scope) {
				var models = scope.modelDirectories;
				scope.effect(
					function () {
						return scope.slots.inject("conversation.input.right", function () {
							return scope.slots.register(
								{
									name: "conversation.input.right",
									id: "provider-quota",
									order: 10,
									locale: NS,
									inject: function (sessionId) {
										var directory = models.directoryFor(sessionId);
										return {
											directory: directory.store,
											load: function () {
												Promise.resolve(directory.load()).catch(function () {});
											},
										};
									},
								},
								ProviderQuotaChip,
							);
						});
					},
					"provider quota chip",
				);
			});

			// The Settings modal gets its own page; the Plugins tab keeps only a
			// release notice or a pointer to that page. Occupying both the bundle's
			// config key and its row's config key is what stops the plugin manager
			// from embedding the same Settings section on either Plugins detail view.
			// `whileServed` keeps all four registrations alive exactly while the Host
			// serves this namespace.
			ctx.inject(["slots", "configForms"], function (scope) {
				var form = scope.configForms.get(NS);
				scope.effect(
					function () {
						return scope.configForms.whileServed([NS], function () {
							var disposers = [
								scope.slots.inject("settings.section.icon", function () {
									return scope.slots.register({ name: "settings.section.icon", id: SETTINGS_ID, order: 30 }, IconGauge);
								}),
								scope.slots.inject("settings.section", function () {
									return scope.slots.register(
										{
											name: "settings.section",
											id: SETTINGS_ID,
											order: 30,
											label: function () {
												return translate("settingsTitle");
											},
											locale: NS,
										},
										settingsSectionOf(form),
									);
								}),
								scope.slots.inject("plugins.bundle.config", function () {
									return scope.slots.register(
										{ name: "plugins.bundle.config", key: "dsh-provider-quota", locale: NS },
										ProviderQuotaBundleNote,
									);
								}),
								scope.slots.inject("plugins.row.config", function () {
									return scope.slots.register(
										{ name: "plugins.row.config", key: ROW_CONFIG_KEY, locale: NS },
										ProviderQuotaRowNote,
									);
								}),
							];
							return function () {
								for (var index = 0; index < disposers.length; index++) disposers[index]();
							};
						});
					},
					"provider quota settings, release notice and row pointer",
				);
			});
		}

		exports.apply = apply;
		exports.inject = ["slots", "locale"];
		// Exposed for this package's own smoke test: the panel only exists while
		// the chip is open, and the chip states are unreachable without a live
		// session, so this is the only way to render them under test.
		exports.__internal = {
			Bar: Bar,
			IconGauge: IconGauge,
			MeasuredRow: MeasuredRow,
			Panel: Panel,
			ProviderQuotaChip: ProviderQuotaChip,
			ProviderQuotaBundleNote: ProviderQuotaBundleNote,
			ProviderQuotaRowNote: ProviderQuotaRowNote,
			ProviderQuotaSettings: ProviderQuotaSettings,
			Ring: Ring,
			UpdateNotice: UpdateNotice,
			UpdateRow: UpdateRow,
			ValuedRow: ValuedRow,
			WindowRow: WindowRow,
			decodeBase64: decodeBase64,
			fallbackValue: fallbackValue,
			heroOf: heroOf,
			installSpecFor: installSpecFor,
			installedVersion: installedVersion,
			isMeasured: isMeasured,
			isNewer: isNewer,
			parseField: parseField,
			PAGE_FIELDS: PAGE_FIELDS,
			PAGE_GROUPS: PAGE_GROUPS,
			RING_STROKE: RING_STROKE,
			providerOf: providerOf,
			remoteErrorText: remoteErrorText,
			remoteResult: remoteResult,
			remoteVersion: remoteVersion,
			resetText: resetText,
			restOf: restOf,
			settingsSectionOf: settingsSectionOf,
			routePaths: routePaths,
			runUpdateCheck: runUpdateCheck,
			thresholdsOf: thresholdsOf,
			toneOfWindow: toneOfWindow,
			updateDecision: updateDecision,
			updateFailure: updateFailure,
			DICTS: DICTS,
			NS: NS,
			REPO: REPO,
			ROW_CONFIG_KEY: ROW_CONFIG_KEY,
			SETTINGS_ID: SETTINGS_ID,
			tOf: tOf,
			// Seams for the smoke test: the adapted list and the per-provider
			// snapshots are fetched inside effects, which no server render runs, and
			// the update check is one more such effect.
			__primeAdapted: function (ids) {
				adaptedCache.ids = ids;
			},
			__primeSnapshot: function (providerId, entry) {
				snapshotCache[providerId] = entry;
			},
			__primeUpdate: function (state) {
				updateSeam = state;
			},
			__subscribeQuotaRefresh: subscribeQuotaRefresh,
			__notifyQuotaRefresh: notifyQuotaRefresh,
		};
		return module.exports;
	},
});
