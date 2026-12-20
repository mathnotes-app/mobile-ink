import { Platform } from "react-native";
import type { NativeSelectionImage, NativeSelectionImageOptions } from "../types";
import { MobileInkCanvasViewManager, MobileInkModule } from "./nativeModules";

type RawSelectionImage = {
  uri?: unknown;
  x?: unknown;
  y?: unknown;
  width?: unknown;
  height?: unknown;
  empty?: unknown;
  error?: unknown;
};

const BACKGROUND = /^(transparent|#[0-9a-fA-F]{6})$/;

/** Validates options before they cross the bridge. */
export function selectionImageArguments(options: NativeSelectionImageOptions): [number, number, string] {
  const scale = options.scale ?? 2;
  const padding = options.padding ?? 0;
  const background = options.background ?? "transparent";
  if (!Number.isFinite(scale) || scale <= 0 || scale > 8) throw new Error("Selection image scale must be in (0, 8]");
  if (!Number.isFinite(padding) || padding < 0 || padding > 512) throw new Error("Selection image padding must be in [0, 512]");
  if (!BACKGROUND.test(background)) throw new Error('Selection image background must be "transparent" or "#RRGGBB"');
  return [scale, padding, background];
}

/** Interprets the native reply: an image, null for no selection, or an error. */
export function parseSelectionImage(raw: RawSelectionImage | null | undefined): NativeSelectionImage | null {
  if (!raw || typeof raw !== "object") throw new Error("Selection image reply is missing");
  if (typeof raw.error === "string") throw new Error(raw.error);
  if (raw.empty === true) return null;
  const { uri, x, y, width, height } = raw;
  if (typeof uri !== "string" || !uri.startsWith("data:image/png;base64,") ||
      ![x, y, width, height].every(value => typeof value === "number" && Number.isFinite(value)) ||
      (width as number) <= 0 || (height as number) <= 0) {
    throw new Error("Selection image reply is malformed");
  }
  return { uri, x: x as number, y: y as number, width: width as number, height: height as number };
}

export function requestSelectionImage(node: number, options: NativeSelectionImageOptions): Promise<NativeSelectionImage | null> {
  const [scale, padding, background] = selectionImageArguments(options);
  if (Platform.OS === "android") {
    if (!MobileInkModule?.getSelectionImage) return Promise.reject(new Error("Selection images need a rebuilt app"));
    return MobileInkModule.getSelectionImage(node, scale, padding, background).then(parseSelectionImage);
  }
  if (!MobileInkCanvasViewManager?.getSelectionImage) return Promise.reject(new Error("Selection images need a rebuilt app"));
  return new Promise((resolve, reject) => {
    MobileInkCanvasViewManager.getSelectionImage(node, scale, padding, background, (raw: RawSelectionImage | null) => {
      try { resolve(parseSelectionImage(raw)); } catch (error) { reject(error); }
    });
  });
}
