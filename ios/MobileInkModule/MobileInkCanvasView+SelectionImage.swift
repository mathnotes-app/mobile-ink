import UIKit

/// "transparent" or "#RRGGBB" to an opaque ARGB value; nil when malformed.
func selectionImageBackgroundArgb(_ value: String) -> UInt32? {
  if value == "transparent" { return 0 }
  guard value.count == 7, value.hasPrefix("#"), let rgb = UInt32(value.dropFirst(), radix: 16) else { return nil }
  return 0xFF00_0000 | rgb
}

extension MobileInkCanvasView {
  /// The selected strokes as a PNG data URI plus their rendered rect in the
  /// superview's points (document points in a continuous document, padding
  /// included), or ["empty": true] without a selection.
  func selectionImage(outputScale: CGFloat, padding: CGFloat, background: String) -> [String: Any] {
    guard !isReleased, let engine = drawingEngine else { return ["error": "Ink canvas is unavailable"] }
    guard outputScale.isFinite, outputScale > 0, padding.isFinite, padding >= 0, scaleX > 0, scaleY > 0 else {
      return ["error": "Invalid selection image options"]
    }
    guard let backgroundArgb = selectionImageBackgroundArgb(background) else {
      return ["error": "Invalid selection image background"]
    }
    if getSelectionCount(engine) == 0 { return ["empty": true] }
    var bounds: [Float] = [0, 0, 0, 0]
    var size: Int32 = 0
    // Engine units are pixels: convert the requested points to engine units.
    let pixelsPerEngineUnit = Float(outputScale / scaleX)
    let data = renderSelectionPNG(engine, pixelsPerEngineUnit, Float(padding * scaleX), backgroundArgb, &bounds, &size)
    guard size > 0, let data else {
      return size == 0 ? ["empty": true] : ["error": "Selection image could not be rendered"]
    }
    defer { freeSerializedData(data) }
    let png = Data(bytes: data, count: Int(size))
    return [
      "uri": "data:image/png;base64," + png.base64EncodedString(),
      "x": CGFloat(bounds[0]) / scaleX,
      "y": CGFloat(bounds[1]) / scaleY,
      "width": CGFloat(bounds[2] - bounds[0]) / scaleX,
      "height": CGFloat(bounds[3] - bounds[1]) / scaleY,
    ]
  }
}
