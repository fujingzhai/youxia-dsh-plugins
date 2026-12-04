/** Shared DSH host/browser contract for the Qoder settings namespace. */

/**
 * Row id this bundle's patch declares, and the host settings namespace unless a
 * profile renames the row. The browser binds its configuration form here first
 * and asks the host only when the host does not serve this namespace, so no
 * registered contribution waits for that answer.
 */
export const QODER_SETTINGS_NAMESPACE = 'provider-qoder'
