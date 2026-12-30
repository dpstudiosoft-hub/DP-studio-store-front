import {
  hasSupabaseServiceRole,
  supabaseRestGetOne,
  type WorkerEnv,
} from './supabaseAuth';

interface CachedAdminIntegrationConfig {
  expiresAt: number;
  values: Partial<WorkerEnv>;
}

const CONFIG_CACHE_TTL_MS = 60_000;
let cachedConfig: CachedAdminIntegrationConfig | null = null;

/**
 * Safely merges Worker environment bindings with non-empty server/integration hints
 * persisted in `site_settings` (`admin_integrations`). Native Worker secrets always win.
 */
export async function resolveWorkerEnvWithSupabase(
  env: WorkerEnv,
  _request?: Request
): Promise<WorkerEnv> {
  if (!hasSupabaseServiceRole(env)) {
    return env;
  }

  const now = Date.now();
  let dbValues: Partial<WorkerEnv> = {};

  if (cachedConfig && cachedConfig.expiresAt > now) {
    dbValues = cachedConfig.values;
  } else {
    try {
      const row = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations&select=value', env);
      const val = (row?.value && typeof row.value === 'object'
        ? (row.value as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const tracking = (val.tracking && typeof val.tracking === 'object'
        ? (val.tracking as Record<string, unknown>)
        : {}) as Record<string, unknown>;

      const parsed: Partial<WorkerEnv> = {};
      if (typeof tracking.metaPixelId === 'string' && tracking.metaPixelId.trim()) {
        parsed.META_PIXEL_ID = tracking.metaPixelId.trim();
      }
      if (typeof tracking.metaCapiToken === 'string' && tracking.metaCapiToken.trim()) {
        parsed.META_CAPI_ACCESS_TOKEN = tracking.metaCapiToken.trim();
      }
      if (typeof tracking.metaTestEventCode === 'string' && tracking.metaTestEventCode.trim()) {
        parsed.META_TEST_EVENT_CODE = tracking.metaTestEventCode.trim();
      }
      if (typeof val.appUrl === 'string' && val.appUrl.trim().startsWith('https://')) {
        parsed.APP_URL = val.appUrl.trim();
      }

      dbValues = parsed;
      cachedConfig = {
        expiresAt: now + CONFIG_CACHE_TTL_MS,
        values: parsed,
      };
    } catch {
      dbValues = {};
    }
  }

  return {
    ...env,
    META_PIXEL_ID: env.META_PIXEL_ID || dbValues.META_PIXEL_ID,
    META_CAPI_ACCESS_TOKEN: env.META_CAPI_ACCESS_TOKEN || dbValues.META_CAPI_ACCESS_TOKEN,
    META_TEST_EVENT_CODE: env.META_TEST_EVENT_CODE || dbValues.META_TEST_EVENT_CODE,
    APP_URL: env.APP_URL || dbValues.APP_URL,
  };
}
