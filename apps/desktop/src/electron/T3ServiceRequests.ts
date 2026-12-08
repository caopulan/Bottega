import { isT3ServiceUrl } from "@renaissancemind/shared/t3ServiceUrls";
import type { CallbackResponse, OnBeforeRequestListenerDetails, Session } from "electron";

export function blockT3ServiceRequests(
  session: Session,
  redirectLocal?: (
    details: OnBeforeRequestListenerDetails,
    callback: (response: CallbackResponse) => void,
  ) => void,
): void {
  session.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (details, callback) => {
    if (redirectLocal && /^\w+:\/\/(?:0\.0\.0\.0|\[::\])(?::|\/)/.test(details.url)) {
      redirectLocal(details, callback);
      return;
    }
    callback({ cancel: isT3ServiceUrl(details.url) });
  });
}
