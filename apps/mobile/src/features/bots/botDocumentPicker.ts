export async function pickBotTextFile(types: string[], maxBytes: number) {
  const { getDocumentAsync } = await import("expo-document-picker");
  const picked = await getDocumentAsync({ type: types, copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const asset = picked.assets[0]!;
  const { File } = await import("expo-file-system");
  const file = new File(asset.uri);
  if (file.size > maxBytes) return { tooLarge: true } as const;
  return { name: asset.name, text: await file.text() } as const;
}
