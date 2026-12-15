import "server-only";
import { adminEnvSchema, cachedEnv, loadEnv, type AdminEnv } from "@gym/env";

/**
 * Validated server environment. Validated once in production; in development again after `.env`
 * changes (the services rebuild with it, e.g. a new email provider).
 */
export const getEnv: () => AdminEnv = cachedEnv(() => loadEnv(adminEnvSchema));
