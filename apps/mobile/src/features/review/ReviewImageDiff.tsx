import type {
  EnvironmentId,
  ReviewDiffImage,
  ReviewDiffImageContentsInput,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Image, Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { reviewEnvironment } from "../../state/review";
import { useEnvironmentQuery } from "../../state/query";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";

function ImagePanel(props: {
  readonly image: ReviewDiffImage | null;
  readonly label: string;
  readonly emptyLabel: string;
  readonly path: string;
  readonly height: number;
  readonly onOpen: (source: FilePreviewSource) => void;
}) {
  const gt = useGT();
  return (
    <View className="min-w-0 flex-1 gap-2">
      <Text
        accessibilityRole="header"
        className="px-1 text-xs font-t3-semibold text-foreground-muted"
      >
        {props.label}
      </Text>
      {props.image ? (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={gt("Open {label} image full screen", { label: props.label })}
          className="overflow-hidden rounded-xl border border-border bg-black/5"
          onPress={() =>
            props.onOpen({
              kind: "image",
              uri: props.image!.dataUrl,
              name: `${props.label}: ${props.path}`,
              mimeType: props.image!.mimeType,
            })
          }
        >
          <Image
            source={{ uri: props.image.dataUrl }}
            resizeMode="contain"
            style={{ width: "100%", height: props.height }}
          />
        </Pressable>
      ) : (
        <View
          className="items-center justify-center rounded-xl border border-border bg-subtle"
          style={{ height: props.height }}
        >
          <Text className="text-sm text-foreground-muted">{props.emptyLabel}</Text>
        </View>
      )}
    </View>
  );
}

export function ImageDiffView(props: {
  readonly path: string;
  readonly oldImage: ReviewDiffImage | null;
  readonly newImage: ReviewDiffImage | null;
}) {
  const gt = useGT();
  const { width } = useWindowDimensions();
  const [preview, setPreview] = useState<FilePreviewSource | null>(null);
  const horizontal = width >= 700;
  return (
    <View className="flex-1 bg-sheet">
      <ScrollView contentContainerClassName={horizontal ? "flex-row gap-4 p-4" : "gap-5 p-4"}>
        <ImagePanel
          image={props.oldImage}
          label={gt("Before")}
          emptyLabel={props.newImage ? gt("File added") : gt("No previous image")}
          path={props.path}
          height={horizontal ? 420 : 240}
          onOpen={setPreview}
        />
        <ImagePanel
          image={props.newImage}
          label={gt("After")}
          emptyLabel={props.oldImage ? gt("File deleted") : gt("No changed image")}
          path={props.path}
          height={horizontal ? 420 : 240}
          onOpen={setPreview}
        />
      </ScrollView>
      <FilePreviewModal source={preview} onRequestClose={() => setPreview(null)} />
    </View>
  );
}

export function ReviewImageDiff(props: {
  readonly environmentId: EnvironmentId;
  readonly input: ReviewDiffImageContentsInput;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    reviewEnvironment.diffImageContents({
      environmentId: props.environmentId,
      input: props.input,
    }),
  );
  if (query.isPending && !query.data) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-sheet">
        <AppActivityIndicator />
        <Text className="text-sm text-foreground-muted">{gt("Loading image diff…")}</Text>
      </View>
    );
  }
  if (!query.data) {
    return (
      <View className="flex-1 items-center justify-center bg-sheet px-6">
        <EmptyState
          title={gt("Image preview unavailable")}
          detail={query.error ?? gt("The image versions could not be loaded.")}
          actionLabel={gt("Try again")}
          onAction={() => void query.refresh()}
        />
      </View>
    );
  }
  return (
    <ImageDiffView
      path={props.input.newPath}
      oldImage={query.data.oldImage}
      newImage={query.data.newImage}
    />
  );
}
