// Negative proof for the client behaviours the smoke suite is supposed to guard:
// each mutation is applied to a THROWAWAY byte-copy of the package and the suite
// is run against it. The source tree and the installed tree are never written —
// which matters because the installed files are hard-linked to the source, so a
// "temporary" edit there is a real edit here.
//
//   node scripts/neg-proof.mjs [pluginDir] [suitePath]
//
// A mutation that produces no failures means the suite has stopped guarding it.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const repoDir = join(here, '..');
const profileCopy = join(
  homedir(),
  '.dsh',
  'profiles',
  process.env.DSH_PROFILE ?? 'desktop',
  'node_modules',
  'dsh-provider-quota',
);
// The copy is only mutated, so it needs no node_modules: the installed package is
// the useful default, and the repository is the fallback.
const pluginDir =
  process.argv[2] ?? (existsSync(join(profileCopy, 'package.json')) ? profileCopy : repoDir);
const suite = process.argv[3] ?? join(here, 'smoke.mjs');
const stage = mkdtempSync(join(tmpdir(), 'dspq-neg-'));
console.log(`mutating copies of: ${pluginDir}`);

/** The mutations: a label and the replacement that breaks the guarded behaviour. */
const MUTATIONS = [
  {
    label: 'the release-notice seat loses its bundle key',
    why: 'the Plugins page no longer finds the notice seat, and embeds the Settings section on the bundle page as a fallback',
    mutate(code) {
      const unkeyed = code.replace(
        '{ name: "plugins.bundle.config", key: "dsh-provider-quota", locale: NS }',
        '{ name: "plugins.bundle.config", key: "provider-quota-card", locale: NS }',
      );
      if (unkeyed === code) throw new Error('bundle config key not found');
      return unkeyed;
    },
  },
  {
    label: 'one label hardcoded',
    why: 'a Chinese literal sneaks back in beside the dictionary lookups',
    mutate: (code) => code.replace('t(field.label)', '"预警阈值"'),
  },
  {
    label: 'dictionaries not registered',
    why: 'the locale namespace is never registered, so an English shell renders raw keys',
    mutate: (code) => code.replace('ctx.locale.register(NS, DICTS)', 'void NS'),
  },
  {
    label: 'settings ignore the served namespace',
    why: 'the section registers without whileServed, so an unserved namespace still shows a Settings page',
    mutate: (code) => code.replace('return scope.configForms.whileServed([NS], function () {', 'return (function () {'),
  },
  {
    label: 'remote answer read as the value',
    why: 'the check takes the answer itself for the bundle list, which is exactly how the update row was lost',
    mutate(code) {
      const direct = code.replace(
        'Promise.resolve(manager.listBundles()).then(remoteResult),',
        'Promise.resolve(manager.listBundles()),',
      );
      if (direct === code) throw new Error('wrapped bundle read not found');
      return direct;
    },
  },
  {
    label: 'unreadable version passes for no update',
    why: 'a comparison that cannot be made answers "current" again, so a broken check looks like an up-to-date install',
    mutate(code) {
      const bail = code.replace('if (installed === null || remote === null) {', 'if (false) {');
      if (bail === code) throw new Error('readability guard not found');
      return bail;
    },
  },
  {
    label: 'the update row is not rendered for a known release',
    why: 'a release the check already found stays invisible on the plugin page',
    mutate(code) {
      const hidden = code.replace('if (update.status === "available") {', 'if (update.status === "never") {');
      if (hidden === code) throw new Error('available-row branch not found');
      return hidden;
    },
  },
  {
    label: 'dismissing a finished update forgets the wrong thing',
    why: 'the reload notice stays in session storage (or on screen), so "知道了" cannot actually close it',
    mutate(code) {
      const kept = code.replace('\t\t\t\t\t\tupdate.dismiss();\n\t\t\t\t\t\tsetStoredNotice(null);', '\t\t\t\t\t\tsetStoredNotice(null);');
      if (kept === code) throw new Error('notice dismiss pair not found');
      return kept;
    },
  },
  {
    label: 'the hour has no budget',
    why: 'the check cadence is bounded by nothing, so a reader who alt-tabs spends the rate limit',
    mutate(code) {
      const unbounded = code.replace('return recent < CHECKS_PER_HOUR;', 'return true;');
      if (unbounded === code) throw new Error('hourly budget not found');
      return unbounded;
    },
  },
  {
    label: 'a re-check blanks the row',
    why: 'the transient checking status takes the row off the card again, which is where it started',
    mutate(code) {
      const blanked = code.replace(
        'if (previous.status === "idle" || previous.status === "checking") next.status = "checking";',
        'next.status = "checking";',
      );
      if (blanked === code) throw new Error('verdict-keeping guard not found');
      return blanked;
    },
  },
  {
    label: 'a failed re-check withdraws the row',
    why: 'an answer that never came passes for "nothing to install", which is the failure this set out to end',
    mutate(code) {
      const withdrawn = code.replace(
        'if (previous.status === "available" || previous.status === "updated") return kept;',
        'if (false) return kept;',
      );
      if (withdrawn === code) throw new Error('row-keeping guard not found');
      return withdrawn;
    },
  },
  {
    label: 'a check landing after unmount still arms',
    why: 'the promise arms a retry timer after the effect has been torn down, and nothing will clear it',
    mutate(code) {
      const orphaned = code.replace('if (live !== true) return status;', 'if (live === "no") return status;');
      if (orphaned === code) throw new Error('liveness guard not found');
      return orphaned;
    },
  },
  {
    label: 'the list names every adapter',
    why: 'a provider this host does not serve is shown as measurable, when its cell stays empty anyway',
    mutate(code) {
      const unserved = code.replace('if (measured === null) measured = listOf("adapted");', 'measured = listOf("adapted");');
      if (unserved === code) throw new Error('matched fallback not found');
      return unserved;
    },
  },
  {
    label: 'the host stops narrowing the list',
    why: 'the discovery answer offers adapters the host never routes, which is what the page then shows',
    file: 'lib/index.js',
    mutate(code) {
      const unnarrowed = code.replace(
        'const matched = available === null ? adapted : adapted.filter((id) => available.includes(id));',
        'const matched = adapted;',
      );
      if (unnarrowed === code) throw new Error('matched narrowing not found');
      return unnarrowed;
    },
  },
  {
    label: 'the rings keep the old thickness',
    why: 'the composer ring goes back to 2.5px and the popover hero to 7px, which is the heavy look this change removes',
    mutate(code) {
      const heavy = code.replace('var RING_STROKE = { chip: 2, hero: 4 };', 'var RING_STROKE = { chip: 2.5, hero: 7 };');
      if (heavy === code) throw new Error('ring weight table not found');
      return heavy;
    },
  },
  {
    label: 'a saved threshold leaves the chip stale',
    why: 'the write succeeds, but open quota views are never told to re-read the re-toned snapshot',
    mutate(code) {
      const silent = code.replace('\t\t\t\t\t\tnotifyQuotaRefresh();\n', '');
      if (silent === code) throw new Error('refresh notification not found');
      return silent;
    },
  },
  {
    label: 'every provider is badged as a plan',
    why: 'an amount-balance provider reads "Plan quota" again instead of "Account balance"',
    mutate(code) {
      const wrong = code.replace(
        'var badgeText = hero === null ? null : isMeasured(hero) ? t("badgePlan") : t("badgeBalance");',
        'var badgeText = t("badgePlan");',
      );
      if (wrong === code) throw new Error('badge choice not found');
      return wrong;
    },
  },
  {
    label: 'an unroutable saved provider still draws a chip',
    why: 'a model or provider removed from the catalog keeps showing its old quota because only the saved selection is read',
    mutate(code) {
      const unroutable = code.replace(
        'if (state === null || state === undefined || state.routable === false || state.routable === null) return null;',
        'if (state === null || state === undefined) return null;',
      );
      if (unroutable === code) throw new Error('routable guard not found');
      return unroutable;
    },
  },
  {
    label: 'a loading or unavailable form stays editable',
    why: 'writable is read without the form being ready, so stale values can be edited and saved against a namespace that is gone',
    mutate(code) {
      const editable = code.replace(
        'var writable = state !== null && state.status === "ready" && state.writable === true && typeof form.mutate === "function";',
        'var writable = state !== null && state.writable === true && typeof form.mutate === "function";',
      );
      if (editable === code) throw new Error('form readiness guard not found');
      return editable;
    },
  },
  {
    label: 'a signed-out account keeps its stale balance',
    why: 'the Host returns the cached wallet with a warning instead of dropping the previous account\'s numbers',
    file: 'lib/index.js',
    mutate(code) {
      const kept = code.replace('if (invalidate) entry.snapshot = null;', 'if (false) entry.snapshot = null;');
      if (kept === code) throw new Error('snapshot invalidation not found');
      return kept;
    },
  },
  {
    label: 'the chip keeps an invalidated balance',
    why: 'the browser stores the Host\'s "signed out" answer without clearing the previously cached balance',
    mutate(code) {
      const stale = code.replace(
        'var previous = invalidate === true ? undefined : snapshotCache[providerId];',
        'var previous = snapshotCache[providerId];',
      );
      if (stale === code) throw new Error('client snapshot invalidation not found');
      return stale;
    },
  },
  {
    label: 'the component row loses its configuration seat',
    why: 'without plugins.row.config the plugin manager embeds the whole Settings section on that row\'s detail page again',
    mutate(code) {
      const unmoved = code.replace(
        '{ name: "plugins.row.config", key: ROW_CONFIG_KEY, locale: NS }',
        '{ name: "plugins.row.config", key: "provider-quota-row", locale: NS }',
      );
      if (unmoved === code) throw new Error('row config key not found');
      return unmoved;
    },
  },
  {
    label: 'an idle bundle section renders empty again',
    why: 'returning nothing leaves the host\'s always-rendered detail section as an empty 32px gap',
    mutate(code) {
      const blank = code.replace('content === null && problem === null', 'false');
      if (blank === code) throw new Error('idle bundle hint branch not found');
      return blank;
    },
  },
  {
    label: 'provider adapters ignore the DSH configured credential reference',
    why: 'the adapter falls back to its old env name even though Settings → Models configured another apiKeyEnv',
    file: 'lib/providers/shared.js',
    mutate(code) {
      const ignored = code.replace(
        "if (typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.length > 0) return profile.apiKeyEnv;",
        'if (false) return profile.apiKeyEnv;',
      );
      if (ignored === code) throw new Error('credential reference branch not found');
      return ignored;
    },
  },
  {
    label: 'provider adapters ignore the DSH configured base URL',
    why: 'reads go back to the hardcoded endpoint instead of the provider baseURL shown in Settings → Models',
    file: 'lib/providers/shared.js',
    mutate(code) {
      const ignored = code.replace(
        "if (typeof profile.baseURL === 'string' && profile.baseURL.length > 0) return profile.baseURL;",
        'if (false) return profile.baseURL;',
      );
      if (ignored === code) throw new Error('base URL branch not found');
      return ignored;
    },
  },
  {
    label: 'adapters guess a wallet when DSH has no resolvable profile',
    why: 'without the profile guard the adapter reads an unresolved wallet configuration instead of refusing clearly',
    file: 'lib/providers/shared.js',
    mutate(code) {
      const guessed = code.replace(
        "if (profile === null || profile === undefined || typeof profile !== 'object') {",
        'if (false) {',
      );
      if (guessed === code) throw new Error('profile guard not found');
      return guessed;
    },
  },
  {
    label: 'localized host errors lose their dictionary key',
    why: 'the Host sends only Chinese fallback text, so an English shell shows the wrong language',
    file: 'lib/providers/shared.js',
    mutate(code) {
      const unkeyed = code.replace(
        "if (typeof key === 'string' && key.length > 0) error.key = key;",
        'if (false) error.key = key;',
      );
      if (unkeyed === code) throw new Error('quotaError key attachment not found');
      return unkeyed;
    },
  },
  {
    label: 'account client version falls back to the hardcoded 0.1.0',
    why: 'the account API call again claims to come from a made-up build instead of the running DSH version',
    file: 'lib/index.js',
    mutate(code) {
      const fixed = code.replace('version: runtimeVersion() ?? PLUGIN_VERSION,', "version: '0.1.0',");
      if (fixed === code) throw new Error('account client version expression not found');
      return fixed;
    },
  },
  {
    label: 'account locale ignores the browser locale',
    why: 'an English or Chinese shell still reports the hardcoded locale to the account API',
    file: 'lib/index.js',
    mutate(code) {
      const fixed = code.replace('locale: meta.locale,', "locale: 'zh-CN',");
      if (fixed === code) throw new Error('account locale expression not found');
      return fixed;
    },
  },
  {
    label: 'host timeout and read interval accept unbounded values',
    why: 'a hand-edited zero timeout or negative interval reaches the request path instead of being clamped to a safe range',
    file: 'lib/index.js',
    mutate(code) {
      const unbounded = code.replace(
        'const deadlineMs = () => boundedMs(config.timeoutMs, 10000, 1000, 300000);',
        'const deadlineMs = () => live(config.timeoutMs, 10000);',
      );
      if (unbounded === code) throw new Error('bounded deadline expression not found');
      return unbounded;
    },
  },
  {
    label: 'self-update calls installBundle again',
    why: 'a bundle that is already installed trips HMR installation and the update never reaches updateBundle',
    mutate(code) {
      const oldPath = code.replace(
        'return Promise.resolve(manager.updateBundle("dsh-provider-quota", state.remote, options)).then(',
        'return Promise.resolve(typeof manager.installBundle === "function" ? manager.installBundle(installSpecFor(state.sha), { enabled: true }) : { ok: false, error: { code: "already-installed", message: "updateBundle was not called" } }).then(',
      );
      if (oldPath === code) throw new Error('updateBundle call not found');
      return oldPath;
    },
  },
  {
    label: 'a short or malformed commit sha is accepted for update',
    why: 'the release row would enable Update with a spec the plugin manager refuses as not pinned to a full commit',
    mutate(code) {
      const accepted = code.replace('/^[0-9a-f]{40}$/i.test(commit.sha)', '/^/.test(commit.sha)');
      if (accepted === code) throw new Error('full commit sha guard not found');
      return accepted;
    },
  },
  {
    label: 'a final release sorts below its own prerelease',
    why: 'version comparison ignores SemVer precedence, so 0.2.10 and 0.2.10-rc.1 are ordered backwards',
    mutate(code) {
      const inverted = code.replace('if (a.pre === null) return 1;', 'if (a.pre === null) return -1;');
      if (inverted === code) throw new Error('prerelease final comparison not found');
      return inverted;
    },
  },
  {
    label: 'a failed first provider-directory read never retries',
    why: 'the chip stays empty for the whole page lifetime after one transient route failure',
    mutate(code) {
      const noRetry = code.replace('if (retry === null) {', 'if (false) {');
      if (noRetry === code) throw new Error('directory retry branch not found');
      return noRetry;
    },
  },
  {
    label: 'the provider directory never refreshes after it first succeeds',
    why: 'enabling or disabling a provider on the Host is never noticed until the page is reloaded',
    mutate(code) {
      const stale = code.replace('attempt(true);', 'void 0;');
      if (stale === code) throw new Error('provider directory refresh call not found');
      return stale;
    },
  },
  {
    label: 'client ignores dictionary keys and renders raw host text',
    why: 'English shells fall back to Chinese Host wording for errors, labels and wallet names',
    mutate(code) {
      const raw = code.replace(
        'function localized(t, key, params, fallback) {',
        'function localized(t, key, params, fallback) { return fallback;',
      );
      if (raw === code) throw new Error('localized helper not found');
      return raw;
    },
  },
];

let proved = 0;
for (const mutation of MUTATIONS) {
  const dir = join(stage, mutation.label.replace(/[^a-z0-9]+/gi, '-'));
  cpSync(pluginDir, dir, {
    recursive: true,
    filter: (src) => !src.slice(pluginDir.length).split(/[\\/]/).includes('node_modules'),
  });
  // The throwaway copy carries the plugin's dependencies as a link rather than a
  // second install. Without them the suite dies at the host half's peer import —
  // a run that mutates the client half would still show its failures, but the
  // counts would describe a truncated run, and a mutation guarded anywhere after
  // that import would be counted as proved without ever being run.
  const modules = join(pluginDir, 'node_modules');
  if (existsSync(modules)) {
    try {
      symlinkSync(modules, join(dir, 'node_modules'), 'junction');
    } catch (error) {
      console.warn(`    (no dependency link for this copy: ${String(error?.message ?? error)})`);
    }
  }
  // A mutation names its own file: most guards live in the client half, and the
  // discovery answer — the list the page finally shows — is the host's.
  const mutatedPath = join(dir, mutation.file ?? join('lib', 'client.js'));
  const before = readFileSync(mutatedPath, 'utf8');
  const after = mutation.mutate(before);
  if (after === before) throw new Error(`mutation "${mutation.label}" changed nothing — the code it targets moved`);
  writeFileSync(mutatedPath, after);
  let out = '';
  try {
    out = execFileSync(process.execPath, [suite], {
      env: { ...process.env, DSPQ_PLUGIN_DIR: dir },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    out = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
  const lines = out.split(/\r?\n/);
  const fails = lines.filter((line) => line.includes('  FAIL  '));
  const passes = lines.filter((line) => line.includes('  PASS  ')).length;
  console.log(`\n=== ${mutation.label}`);
  console.log(`    ${mutation.why}`);
  console.log(`    ${passes} PASS, ${fails.length} FAIL`);
  for (const line of fails) console.log(`   ${line.trim()}`);
  if (fails.length > 0) proved += 1;
}

rmSync(stage, { recursive: true, force: true });
console.log(`\nmutations that produced failures: ${proved}/${MUTATIONS.length}`);
process.exit(proved === MUTATIONS.length ? 0 : 1);
