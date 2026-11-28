import { useGT } from "gt-react";
import { useRef, useState } from "react";
import { Button } from "../ui/button";

export function BotMarkdownFile({
  filename,
  value,
  disabled,
  onImport,
}: {
  filename: string;
  value: string;
  disabled: boolean;
  onImport: (text: string) => void;
}) {
  const gt = useGT(),
    file = useRef<HTMLInputElement | null>(null),
    [error, setError] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      <input
        hidden
        ref={file}
        type="file"
        accept=".md,.txt,text/markdown,text/plain"
        onChange={async (e) => {
          const picked = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!picked) return;
          if (picked.size > 12288) {
            setError(gt("Choose a Markdown file under 12 KiB."));
            return;
          }
          try {
            onImport(await picked.text());
            setError("");
          } catch {
            setError(gt("Could not read this file."));
          }
        }}
      />
      <Button
        variant="outline"
        type="button"
        disabled={disabled}
        onClick={() => file.current?.click()}
      >
        {gt("Import Markdown")}
      </Button>
      <Button
        variant="outline"
        type="button"
        disabled={!value}
        onClick={() => {
          const link = document.createElement("a"),
            url = URL.createObjectURL(new Blob([value], { type: "text/markdown;charset=utf-8" }));
          link.href = url;
          link.download = filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        {gt("Export Markdown")}
      </Button>
      {error && <p role="status">{error}</p>}
    </div>
  );
}
