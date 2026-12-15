const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeListingId(id: string): string {
  if (!uuidPattern.test(id)) throw new Error("Invalid listing ID");
  const hex = id.replaceAll("-", "");
  const bytes = hex.match(/../g);
  if (!bytes) throw new Error("Invalid listing ID");
  return btoa(bytes.map((byte) => String.fromCharCode(parseInt(byte, 16))).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function decodeListingId(code: string): string | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(code)) return null;
  const bytes = atob(`${code.replaceAll("-", "+").replaceAll("_", "/")}==`);
  const hex = Array.from(bytes, (byte) => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return encodeListingId(id) === code ? id : null;
}
