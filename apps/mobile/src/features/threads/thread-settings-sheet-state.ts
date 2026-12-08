import type { ModelOption, ProviderGroup } from "../../lib/modelOptions";
import type {
  ModelFavorite,
  ModelSelection,
  ProviderInstanceId,
  ProviderOptionSelection,
} from "@renaissancemind/contracts";
import {
  createModelSelection,
  modelFavoriteIdentityKey,
  modelFavoritesEqual,
  normalizeProviderOptionSelections,
  providerOptionSelectionsEqual,
} from "@renaissancemind/shared/model";

export function modelFavoriteKey(provider: ProviderInstanceId, model: string): string {
  return `${provider}:${model}`;
}

export function favoritesFirst(
  models: ReadonlyArray<ModelOption>,
  favoriteKeys: ReadonlySet<string>,
): ReadonlyArray<ModelOption> {
  const favorites: ModelOption[] = [];
  const others: ModelOption[] = [];
  for (const model of models) {
    (favoriteKeys.has(model.key) ? favorites : others).push(model);
  }
  return [...favorites, ...others];
}

export function modelMatchesCatalogQuery(input: {
  readonly model: ModelOption;
  readonly providerLabel: string;
  readonly query: string;
}): boolean {
  const query = input.query.trim().toLocaleLowerCase();
  if (query.length === 0) {
    return true;
  }

  return [
    input.model.label,
    input.model.subtitle,
    input.model.selection.model,
    input.providerLabel,
  ].some((value) => value.toLocaleLowerCase().includes(query));
}

export function isModelOptionApplied(input: {
  readonly option: ModelOption;
  readonly selectedModel: ModelSelection | null;
  readonly favorites?: ReadonlyArray<ModelFavorite>;
}): boolean {
  const { option, selectedModel } = input;
  if (
    !selectedModel ||
    option.selection.instanceId !== selectedModel.instanceId ||
    option.selection.model !== selectedModel.model
  ) {
    return false;
  }
  if (!option.favoriteEntry) {
    return true;
  }
  const activeOptions = normalizeProviderOptionSelections(selectedModel.options ?? []);
  if (option.favoriteEntry.options !== undefined) {
    return providerOptionSelectionsEqual(activeOptions, option.favoriteEntry.options);
  }
  const hasMatchingConfiguredFavorite = (input.favorites ?? []).some(
    (favorite) =>
      favorite.provider === selectedModel.instanceId &&
      favorite.model === selectedModel.model &&
      favorite.options !== undefined &&
      providerOptionSelectionsEqual(activeOptions, favorite.options),
  );
  return !hasMatchingConfiguredFavorite;
}

export function resolveMobileFavoriteTarget(input: {
  readonly option: ModelOption;
  readonly favorites: ReadonlyArray<ModelFavorite>;
  readonly displayedModelSelection: ModelSelection | null;
  readonly isDisplayed: boolean;
  readonly restoreSelection?: (selection: ModelSelection) => ModelSelection;
}): {
  readonly isFavorite: boolean;
  readonly target: ModelFavorite;
} {
  if (input.option.favoriteEntry) {
    return { isFavorite: true, target: input.option.favoriteEntry };
  }
  const provider = input.option.selection.instanceId;
  const model = input.option.selection.model;
  const rawOptions = input.isDisplayed
    ? (input.displayedModelSelection?.options ?? [])
    : input.restoreSelection
      ? (input.restoreSelection(input.option.selection).options ?? [])
      : (input.option.selection.options ?? []);
  const targetOptions = normalizeProviderOptionSelections(rawOptions);
  const exactMatch = input.favorites.find((favorite) =>
    modelFavoritesEqual(favorite, { provider, model, options: targetOptions }),
  );
  if (exactMatch) {
    return { isFavorite: true, target: exactMatch };
  }
  if (targetOptions.length === 0) {
    const legacyMatch = input.favorites.find(
      (favorite) =>
        favorite.provider === provider &&
        favorite.model === model &&
        favorite.options === undefined,
    );
    if (legacyMatch) {
      return { isFavorite: true, target: legacyMatch };
    }
  }
  return {
    isFavorite: false,
    target: { provider, model, options: targetOptions },
  };
}

export function visibleCatalogModels(input: {
  readonly models: ReadonlyArray<ModelOption>;
  readonly providerLabel: string;
  readonly query: string;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly favorites?: ReadonlyArray<ModelFavorite>;
  readonly describeFavoriteOptions?: (
    model: ModelOption,
    options: ReadonlyArray<ProviderOptionSelection> | undefined,
  ) => string | null;
  readonly favoritesOnly: boolean;
  readonly showLegacy: boolean;
  readonly isDisplayed: (model: ModelOption) => boolean;
}): ReadonlyArray<ModelOption> {
  if (input.favoritesOnly && input.favorites) {
    const modelByKey = new Map(input.models.map((model) => [model.key, model] as const));
    const seenKeys = new Set<string>();
    const favoriteModels: ModelOption[] = [];
    for (const favorite of input.favorites) {
      const base = modelByKey.get(modelFavoriteKey(favorite.provider, favorite.model));
      if (!base) continue;
      const key = modelFavoriteIdentityKey(favorite);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const optionsLabel = input.describeFavoriteOptions?.(base, favorite.options) ?? null;
      const option: ModelOption = {
        ...base,
        key,
        catalogKey: base.key,
        favoriteEntry: favorite,
        preserveSelectionOptions: favorite.options !== undefined,
        subtitle: [base.subtitle, optionsLabel].filter(Boolean).join(" · "),
        selection:
          favorite.options !== undefined
            ? createModelSelection(
                base.selection.instanceId,
                base.selection.model,
                favorite.options,
              )
            : base.selection,
      };
      if (
        modelMatchesCatalogQuery({
          model: option,
          providerLabel: input.providerLabel,
          query: input.query,
        })
      ) {
        favoriteModels.push(option);
      }
    }
    return favoriteModels;
  }

  const catalogModels =
    input.showLegacy || input.favoritesOnly || input.query.trim().length > 0
      ? input.models
      : input.models.filter(
          (model) =>
            !model.isLegacy || input.isDisplayed(model) || input.favoriteKeys.has(model.key),
        );
  return favoritesFirst(
    catalogModels.filter(
      (model) =>
        (!input.favoritesOnly || input.favoriteKeys.has(model.key)) &&
        modelMatchesCatalogQuery({
          model,
          providerLabel: input.providerLabel,
          query: input.query,
        }),
    ),
    input.favoriteKeys,
  );
}

export function pendingModelAfterPress(input: {
  readonly current: ModelOption | null;
  readonly pressed: ModelOption;
  readonly pressedIsApplied: boolean;
  readonly restoreSelection?: (selection: ModelSelection) => ModelSelection;
}): ModelOption | null {
  if (input.pressedIsApplied) {
    return null;
  }
  if (input.current?.key === input.pressed.key) {
    return input.current;
  }
  return input.pressed.preserveSelectionOptions || !input.restoreSelection
    ? input.pressed
    : { ...input.pressed, selection: input.restoreSelection(input.pressed.selection) };
}

export function canCommitPendingModel(
  pending: ModelOption,
  groups: ReadonlyArray<ProviderGroup>,
): boolean {
  return groups.some((group) =>
    group.models.some(
      (model) =>
        model.selection.instanceId === pending.selection.instanceId &&
        model.selection.model === pending.selection.model &&
        !model.isUnavailable &&
        !model.isHidden,
    ),
  );
}

export function providerSectionIsCollapsed(input: {
  readonly defaultExpanded: boolean;
  readonly hasExpansionOverride: boolean;
  readonly isNarrowed: boolean;
}): boolean {
  if (input.isNarrowed) {
    return false;
  }
  return input.defaultExpanded ? input.hasExpansionOverride : !input.hasExpansionOverride;
}
