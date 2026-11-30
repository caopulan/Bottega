import { requireNativeModule } from "expo";

export interface NativeFolderFile {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

export interface NativeFolderSelection {
  readonly files: ReadonlyArray<NativeFolderFile>;
  readonly truncated: boolean;
}

export interface NativeAnnotationPoint {
  readonly x: number;
  readonly y: number;
}

export interface NativeAnnotationStroke {
  readonly id?: string;
  readonly color: string;
  readonly width: number;
  readonly points: ReadonlyArray<NativeAnnotationPoint>;
}

const NativeControls = requireNativeModule<{
  pickFolder(maxFiles: number): Promise<NativeFolderSelection | null>;
  annotateImage(
    uri: string,
    strokes: ReadonlyArray<NativeAnnotationStroke>,
    outputName: string,
  ): Promise<{ uri: string; mimeType: string; sizeBytes: number }>;
}>("T3NativeControls");

export function pickNativeFolder(maxFiles: number) {
  return NativeControls.pickFolder(maxFiles);
}

export function annotateNativeImage(
  uri: string,
  strokes: ReadonlyArray<NativeAnnotationStroke>,
  outputName: string,
) {
  return NativeControls.annotateImage(uri, strokes, outputName);
}
