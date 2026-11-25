export function isPrivateHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".ts.net")) return true;

  const address = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1] ?? host;
  const octets = address.split(".");
  if (
    octets.length === 4 &&
    octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  ) {
    const first = Number(octets[0]);
    const second = Number(octets[1]);
    return (
      first === 10 ||
      first === 127 ||
      (first === 100 && second >= 64 && second <= 127) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    );
  }
  return /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]+$/i.test(host);
}

export function isPrivateRequestUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (
      ["file:", "app:", "about:", "data:", "blob:", "t3code:", "t3code-dev:"].includes(url.protocol)
    )
      return true;
    return ["http:", "https:", "ws:", "wss:"].includes(url.protocol) && isPrivateHost(url.hostname);
  } catch {
    return false;
  }
}
