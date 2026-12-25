const AGENT_CATALOG_CHANGED_EVENT = "speckit:agent-catalog-changed";

/** Broadcast that the gateway's configured ACP harness catalog changed (install, toggle, or removal). */
export function announceAgentCatalogChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AGENT_CATALOG_CHANGED_EVENT));
}

/** Subscribe to `announceAgentCatalogChanged`; returns an unsubscribe function. */
export function subscribeAgentCatalogChanged(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener(AGENT_CATALOG_CHANGED_EVENT, handler);
  return () => window.removeEventListener(AGENT_CATALOG_CHANGED_EVENT, handler);
}
