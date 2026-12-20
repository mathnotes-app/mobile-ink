import CoreGraphics

/// Selection geometry shared by the canvas view's hit tests. Touches are read
/// in the superview's coordinates and scaled into engine pixels, so hit tests
/// compare against engine bounds converted back into that same space. A
/// continuous document crops the canvas view to its render viewport, which
/// moves the view's frame origin as the document scrolls; a view-local rect
/// would be offset from the touch by that origin.
enum MobileInkSelectionGeometry {
  /// Engine-pixel bounds `[minX, minY, maxX, maxY]` as a rect in the space
  /// touches are read in, or nil when the bounds are empty or not finite.
  static func touchSpaceRect(bounds: [Float], scaleX: CGFloat, scaleY: CGFloat) -> CGRect? {
    guard bounds.count == 4, scaleX > 0, scaleY > 0 else { return nil }
    let rect = CGRect(
      x: CGFloat(bounds[0]) / scaleX,
      y: CGFloat(bounds[1]) / scaleY,
      width: CGFloat(bounds[2] - bounds[0]) / scaleX,
      height: CGFloat(bounds[3] - bounds[1]) / scaleY
    )
    // CGRect.width reports the standardized (absolute) width, so a rect
    // built from inverted or overflowing bounds can pass a `> 0` check
    // while its origin and midpoints are infinite or NaN. Setting such a
    // frame raises CALayerInvalidGeometry and terminates the app.
    guard bounds[2] > bounds[0], bounds[3] > bounds[1],
          rect.width > 0, rect.height > 0,
          rect.minX.isFinite, rect.minY.isFinite,
          rect.maxX.isFinite, rect.maxY.isFinite else {
      return nil
    }
    return rect
  }

  /// The same rect in the coordinates of a view whose frame starts at `origin`.
  static func viewRect(_ touchSpaceRect: CGRect, frameOrigin origin: CGPoint) -> CGRect {
    touchSpaceRect.offsetBy(dx: -origin.x, dy: -origin.y)
  }

  /// A touch-space rect as reported to JavaScript. Selection events and
  /// selection images report document points, the coordinates JavaScript
  /// lays pages out in, so they use the touch-space rect: the view-local rect
  /// would be offset by the crop origin once the document scrolls.
  static func documentPayload(_ touchSpaceRect: CGRect) -> [String: CGFloat] {
    [
      "x": touchSpaceRect.minX,
      "y": touchSpaceRect.minY,
      "width": touchSpaceRect.width,
      "height": touchSpaceRect.height,
    ]
  }

  static func contains(_ rect: CGRect, _ location: CGPoint, padding: CGFloat) -> Bool {
    rect.insetBy(dx: -padding, dy: -padding).contains(location)
  }
}
