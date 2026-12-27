export const MAX_SHARE_BYTES = 32 * 1024;

export type DecodedHash =
  | { kind: "missing" }
  | { kind: "invalid" }
  | { kind: "valid"; source: string };

function encodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function encodeShareHash(source: string): string | null {
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > MAX_SHARE_BYTES) return null;
  return "#code=" + encodeBytes(bytes);
}

export function decodeShareHash(hash: string): DecodedHash {
  if (hash === "" || hash === "#") return { kind: "missing" };
  if (!hash.startsWith("#code=")) return { kind: "invalid" };
  const encoded = hash.slice(6);
  if (encoded.length > Math.ceil(MAX_SHARE_BYTES * 4 / 3) ||
    encoded.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(encoded)) return { kind: "invalid" };

  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const decoded = atob(padded);
    const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
    if (bytes.length > MAX_SHARE_BYTES || encodeBytes(bytes) !== encoded) return { kind: "invalid" };
    return { kind: "valid", source: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { kind: "invalid" };
  }
}
