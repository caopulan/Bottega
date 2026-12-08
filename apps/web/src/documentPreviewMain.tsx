import { documentPreviewRequest } from "@renaissancemind/shared/filePreview";
import { T } from "gt-react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import BinaryViewer from "./components/files/BinaryViewer";
import OfficeViewer from "./components/files/OfficeViewer";
import { PreviewPositionKey } from "./components/files/previewPosition";
import { SharedTooltipProvider } from "./components/ui/shared-tooltip";
import { I18nProvider } from "./i18n/I18nProvider";
import { startI18n, whenLocaleReady } from "./i18n/runtime";
import { refreshTheme } from "./hooks/useTheme";

const request = documentPreviewRequest(new URL(location.href));
const root = document.getElementById("t3-document-preview");
if (root) {
  refreshTheme();
  startI18n();
  void whenLocaleReady().then(() =>
    createRoot(root).render(
      <I18nProvider>
        <SharedTooltipProvider>
          <PreviewPositionKey
            value={request ? JSON.stringify([new URL(request.src).pathname, request.name]) : null}
          >
            {request ? (
              request.kind === "archive" || request.kind === "sqlite" ? (
                <BinaryViewer {...request} kind={request.kind} />
              ) : (
                <OfficeViewer {...request} kind={request.kind} />
              )
            ) : (
              <p className="p-4 text-sm">
                <T>The file is unavailable.</T>
              </p>
            )}
          </PreviewPositionKey>
        </SharedTooltipProvider>
      </I18nProvider>,
    ),
  );
}
