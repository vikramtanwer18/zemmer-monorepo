import "server-only";
import { cachedEnv, loadEnv, webEnvSchema, type WebEnv } from "@gym/env";

/**
 * Validated server environment. Validated once in production; in development again after `.env`
 * changes (the services rebuild with it, e.g. a new email provider).
 */
export const getEnv: () => WebEnv = cachedEnv(() => loadEnv(webEnvSchema));
