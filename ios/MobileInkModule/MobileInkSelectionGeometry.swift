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

  static func contains(_ rect: CGRect, _ location: CGPoint, padding: CGFloat) -> Bool {
    rect.insetBy(dx: -padding, dy: -padding).contains(location)
  }

  /// The resize handle within `hitRadius` of `location`, numbered row by row
  /// from the top-left corner (0) to the bottom-right corner (7), with the
  /// edge midpoints between; nil when no handle is that close.
  static func handleIndex(_ rect: CGRect, _ location: CGPoint, hitRadius: CGFloat) -> Int32? {
    let handles: [(Int32, CGPoint)] = [
      (0, CGPoint(x: rect.minX, y: rect.minY)),
      (1, CGPoint(x: rect.midX, y: rect.minY)),
      (2, CGPoint(x: rect.maxX, y: rect.minY)),
      (3, CGPoint(x: rect.minX, y: rect.midY)),
      (4, CGPoint(x: rect.maxX, y: rect.midY)),
      (5, CGPoint(x: rect.minX, y: rect.maxY)),
      (6, CGPoint(x: rect.midX, y: rect.maxY)),
      (7, CGPoint(x: rect.maxX, y: rect.maxY)),
    ]
    let radiusSquared = hitRadius * hitRadius
    for (index, point) in handles {
      let dx = location.x - point.x
      let dy = location.y - point.y
      if dx * dx + dy * dy <= radiusSquared {
        return index
      }
    }
    return nil
  }
}
