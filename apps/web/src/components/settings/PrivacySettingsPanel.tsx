import { T, useGT } from "gt-react";

import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

export function PrivacySettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="privacy-policy" title={gt("Privacy policy")}>
        <div className="space-y-4 px-4 py-4 text-sm leading-6 text-muted-foreground sm:px-5">
          <p>
            <T>
              Your Bottega server stores projects, threads and settings on the machine that hosts
              it. Connecting a phone or browser lets that client access data authorized by your
              server. The host operator controls access, backups and retention.
            </T>
          </p>
          <p>
            <T>
              When you send a prompt, the selected agent and its provider process the prompt,
              attachments and tool results under their own terms. Features you configure, including
              remote connections, external integrations and push notifications, may send data to the
              corresponding services. Review the providers and endpoints configured on your host
              before sharing sensitive material.
            </T>
          </p>
          <p>
            <T>Report security issues through the project security policy.</T>
          </p>
          <p>
            <a
              className="text-foreground underline underline-offset-2"
              href="https://github.com/caopulan/bottega/blob/main/SECURITY.md"
              target="_blank"
              rel="noreferrer noopener"
            >
              <T>View the security policy</T>
            </a>
          </p>
        </div>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
