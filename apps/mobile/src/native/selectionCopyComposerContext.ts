import type { ComposerContextClipboardFragment } from "@renaissancemind/contracts";
import {
  formatComposerContextReference,
  replaceComposerContextReferences,
} from "@renaissancemind/shared/composerContextReferences";
import type { SelectionCopyEvent } from "react-native-enriched-markdown";
import { referencedComposerContext } from "../lib/composerContext";

/**
 * Attaches T3 context metadata when a copied selection includes a context reference backed by
 * `fragment`, canonicalizing matched link labels to their record labels. Selections without
 * matching records leave the native clipboard untouched.
 */
export function writeCopiedSelectionComposerContext(
  event: Pick<SelectionCopyEvent, "format" | "text">,
  fragment: ComposerContextClipboardFragment,
  attach: (
    text: string,
    fragment: ComposerContextClipboardFragment,
    expectedText: string,
  ) => Promise<void>,
): boolean {
  if (event.format === "imageUrls") return false;
  const recordById = new Map(fragment.records.map((record) => [record.contextId, record]));
  let matched = false;
  const canonical = replaceComposerContextReferences(event.text, (reference) => {
    const record = recordById.get(reference.contextId);
    if (record?.kind !== reference.kind) return reference.source;
    matched = true;
    return formatComposerContextReference({ ...reference, label: record.label });
  });
  if (!matched) return false;
  const selected = referencedComposerContext(canonical, fragment);
  if (!selected) return false;
  void attach(canonical, { ...fragment, records: selected.records }, event.text).catch(() => {});
  return true;
}
