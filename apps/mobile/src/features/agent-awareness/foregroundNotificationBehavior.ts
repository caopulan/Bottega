import type { Notification, NotificationBehavior } from "expo-notifications";

import { notificationTargetsScreen } from "./notificationPayload";

const SHOW: NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};

const SUPPRESS: NotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

export function foregroundNotificationBehavior(
  notification: Notification,
  pathnameOnScreen: string | null,
): NotificationBehavior {
  if (notificationTargetsScreen({ notification }, pathnameOnScreen)) {
    return SUPPRESS;
  }
  return SHOW;
}
