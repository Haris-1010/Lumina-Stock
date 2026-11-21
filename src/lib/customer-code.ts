export function customerCode(customer: { id: string; metadata?: unknown }): string {
  const metadata = customer.metadata as Record<string, unknown> | null;
  if (typeof metadata?.code === "string" && metadata.code.trim()) return metadata.code;
  // No stored code — fall back to a short, stable code derived from the id
  // instead of showing the full 25-character customer id.
  return `C-${customer.id.slice(-6).toUpperCase()}`;
}
