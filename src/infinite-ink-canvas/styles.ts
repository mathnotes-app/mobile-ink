import { StyleSheet } from "react-native";
import type { InkDisplayAppearance } from "../displayAppearance";

export const LIGHT_BACKDROP = "#F4F6F8";
const DARK_BACKDROP = "#171717";

/** Canvas backdrop behind and between pages; also colors the page masks. */
export const backdropColor = (appearance?: InkDisplayAppearance): string =>
  appearance === "dark" ? DARK_BACKDROP : LIGHT_BACKDROP;

export const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: LIGHT_BACKDROP,
  },
  viewport: {
    flex: 1,
    overflow: "hidden",
  },
  canvasShell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-start",
    zIndex: 1,
  },
  page: {
    position: "absolute",
    left: 0,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },
  pageLabel: {
    position: "absolute",
    top: 12,
    right: 14,
    color: "rgba(71, 85, 105, 0.32)",
    fontSize: 13,
    fontWeight: "700",
  },
  hiddenLayer: {
    opacity: 0,
  },
  pageBreak: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(100, 116, 139, 0.18)",
    zIndex: 3,
  },
});
