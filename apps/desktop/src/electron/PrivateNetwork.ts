import { isPrivateRequestUrl } from "@t3tools/shared/privateNetwork";
import type { CallbackResponse, OnBeforeRequestListenerDetails, Session } from "electron";

export function restrictSessionRequests(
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
    callback({ cancel: !isPrivateRequestUrl(details.url) });
  });
}
