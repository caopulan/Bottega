import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/ui/Button";
import { AppText as Text } from "../../components/ui/AppText";
import { uuidv4 } from "../../lib/uuid";
async function readMarkdown() {
  const picker = await import("expo-document-picker");
  const picked = await picker.getDocumentAsync({
    type: ["text/plain", "text/markdown"],
    copyToCacheDirectory: true,
  });
  if (picked.canceled) return null;
  const { File } = await import("expo-file-system");
  const file = new File(picked.assets[0]!.uri);
  if (file.size > 12288) return { tooLarge: true } as const;
  return { text: await file.text() } as const;
}
async function exportMarkdown(filename: string, value: string) {
  const { Directory, File, Paths } = await import("expo-file-system");
  const sharing = await import("expo-sharing");
  const directory = new Directory(Paths.cache, "bot-export-" + uuidv4());
  try {
    directory.create();
    const file = new File(directory, filename);
    file.create();
    file.write(value);
    await sharing.shareAsync(file.uri, { mimeType: "text/markdown", dialogTitle: filename });
  } finally {
    if (directory.exists) directory.delete();
  }
}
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
    [error, setError] = useState("");
  return (
    <View className="flex-row flex-wrap gap-2">
      <Button
        size="compact"
        label={gt("Import Markdown")}
        disabled={disabled}
        onPress={async () => {
          try {
            const result = await readMarkdown();
            if (!result) return;
            if (result.tooLarge) {
              setError(gt("Choose a Markdown file under 12 KiB."));
              return;
            }
            onImport(result.text);
            setError("");
          } catch {
            setError(gt("Could not read this file."));
          }
        }}
      />
      <Button
        size="compact"
        label={gt("Export Markdown")}
        disabled={!value}
        onPress={async () => {
          try {
            await exportMarkdown(filename, value);
            setError("");
          } catch {
            setError(gt("Could not share this file."));
          }
        }}
      />
      {!!error && <Text>{error}</Text>}
    </View>
  );
}
