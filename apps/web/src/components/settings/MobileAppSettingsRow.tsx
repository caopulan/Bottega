import { T, useGT } from "gt-react";

import { MOBILE_APP_URL } from "../../branding";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function MobileAppSettingsRow() {
  const setting = useSearchableSetting();
  const gt = useGT();
  return (
    <SettingsRow
      {...setting("mobile-app")}
      description={gt("Connect to your server from your phone or tablet.")}
      control={
        <Button
          size="sm"
          variant="outline"
          render={<a href={MOBILE_APP_URL} target="_blank" rel="noopener noreferrer" />}
        >
          <T>View source</T>
        </Button>
      }
    />
  );
}
