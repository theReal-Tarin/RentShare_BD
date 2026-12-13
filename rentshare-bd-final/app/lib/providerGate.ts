import "server-only";

// No runtime switch can authorize a provider. Replacement requires a reviewed
// adapter, written multi-merchant approval and a separately accepted deployment.
export function requireProviderWorker(): void {
  throw new Error("The payment provider is not authorized.");
}
