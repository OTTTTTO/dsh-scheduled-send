// Persisted plugin settings: <dataDir>/config.json.
//
// The cordis row's `config` block supplies the initial defaults; the settings
// route writes a per-install override into the data directory, so a user can
// flip a switch from the plugin's own panel without editing YAML.

import { fs } from './deps.js';

/** Defaults for one install; a row `config` may override any of them. */
export const SETTINGS_DEFAULTS = Object.freeze({
  /**
   * Deliver a due task into its conversation even when that conversation has no
   * live agent — the host resumes the session first. Off by default: waking a
   * session starts a model turn, which the user may not want implicitly.
   */
  deliverWithoutLiveAgent: false,
});

/**
 * Keep only known settings of the right type, starting from the defaults.
 * @param {unknown} input raw persisted/row values
 * @param {typeof SETTINGS_DEFAULTS} [defaults]
 * @returns {typeof SETTINGS_DEFAULTS}
 */
export function normalizeSettings(input, defaults = SETTINGS_DEFAULTS) {
  const out = { ...defaults };
  if (input && typeof input === 'object') {
    if (typeof input.deliverWithoutLiveAgent === 'boolean') out.deliverWithoutLiveAgent = input.deliverWithoutLiveAgent;
  }
  return out;
}

/**
 * Settings store backed by one JSON file in the plugin data directory.
 * @param {{dataDir: string, defaults?: typeof SETTINGS_DEFAULTS}} opts
 */
export function createSettingsStore({ dataDir, defaults = SETTINGS_DEFAULTS }) {
  const path = `${dataDir}/config.json`;
  let values = { ...defaults };

  return {
    /** Current effective settings (a copy). */
    get() {
      return { ...values };
    },

    /** Restore the persisted override when it exists; keep defaults otherwise. */
    async load() {
      try {
        values = normalizeSettings(JSON.parse(await fs.readFile(path, 'utf8')), defaults);
      } catch {
        /* missing/corrupt → defaults */
      }
      return this.get();
    },

    /**
     * Merge one patch, persist it, and return the effective settings.
     * @param {Record<string, unknown>} patch
     */
    async save(patch) {
      values = normalizeSettings({ ...values, ...(patch && typeof patch === 'object' ? patch : {}) }, defaults);
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path, JSON.stringify(values, null, 2) + '\n', 'utf8');
      return this.get();
    },
  };
}
