const T3_SERVICE_DOMAINS = ["t3.codes", "t3.sh", "t3.chat"];

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

export function isT3ServiceHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return T3_SERVICE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function isT3ServiceUrl(value: string | URL): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (isT3ServiceHost(url.hostname)) return true;

  const host = normalizeHost(url.hostname);
  const path = url.pathname.toLowerCase();
  // The upstream updater and model catalog use GitHub rather than a T3 hostname.
  return (
    (host === "github.com" && /^\/pingdotgg\/t3code\/releases(?:\/|\.atom$|$)/.test(path)) ||
    (host === "api.github.com" && /^\/repos\/pingdotgg\/t3code\/releases(?:\/|$)/.test(path)) ||
    (host === "raw.githubusercontent.com" &&
      path === "/pingdotgg/t3code/main/apps/server/src/provider/model-manifest.json")
  );
}
