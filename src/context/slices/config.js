// Config slice (§3.2, §3.6 of docs/RESTORE-SPEC.md): the public server configuration from
// GET /signerapp/api/config (src/api/config.js), loaded once per tab. Owner: F3a.
//
// Returned shape:
//   { loaded, error, config: ServerConfigPublic|null, defaultChainId, chains, features,
//     gasRequest: { mailto }, dedicatedOrigin, spaces, publish: { sftp }, uploader: { hosts },
//     oceanPortalUrl, reload() }
// Until the configuration has loaded (and if it fails) every feature is off and there are no
// chains, so every chain view shows "contract not configured" rather than guessing an address.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clearConfigCache, getConfig } from '../../api/config.js';

const FEATURES_OFF = Object.freeze({ publish: false, gasRequest: false, mydid: false, deviceVault: false, ens: false, uploader: false });

/**
 * The slice value for a load state: the configuration's fields when there is one, safe empty
 * values otherwise. Pure, for the hook below and for tests.
 */
export function configSliceValue({ config = null, loaded = false, error = null, reload = async () => {} } = {}) {
  return {
    loaded,
    error,
    config,
    defaultChainId: config?.defaultChainId ?? 100,
    chains: config?.chains ?? {},
    features: config?.features ?? FEATURES_OFF,
    gasRequest: config?.gasRequest ?? { mailto: null },
    dedicatedOrigin: config?.dedicatedOrigin ?? null,
    spaces: config?.spaces ?? {},
    publish: config?.publish ?? { sftp: false },
    uploader: config?.uploader ?? { hosts: [] },
    oceanPortalUrl: config?.oceanPortalUrl ?? null,
    reload
  };
}

export function useConfigSlice() {
  const [state, setState] = useState({ config: null, loaded: false, error: null });
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let live = true;
    getConfig().then(
      (config) => { if (live) setState({ config, loaded: true, error: null }); },
      (err) => { if (live) setState((prev) => ({ ...prev, loaded: true, error: err?.message || String(err) })); }
    );
    return () => { live = false; };
  }, [generation]);

  const reload = useCallback(async () => {
    clearConfigCache();
    setGeneration((g) => g + 1);
  }, []);

  return useMemo(() => configSliceValue({ ...state, reload }), [state, reload]);
}
