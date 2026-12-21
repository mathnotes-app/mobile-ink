import CoreGraphics

// A continuous document crops the canvas view to its render viewport, so the
// view's frame origin follows the scroll position while touches are read in
// the superview's (document) coordinates. Hit tests must use the touch-space
// rect; the view-local rect is offset by the crop origin.
@main
struct SelectionGeometrySmoke {
  static func main() {
    let scale: CGFloat = 2
    // A stroke selected at document points x 380...440, y 1478...1558.
    let bounds: [Float] = [760, 2956, 880, 3116]
    guard let touchRect = MobileInkSelectionGeometry.touchSpaceRect(bounds: bounds, scaleX: scale, scaleY: scale) else {
      fatalError("Valid bounds produced no rect")
    }
    precondition(touchRect == CGRect(x: 380, y: 1478, width: 60, height: 80))

    // Scrolled down: the cropped view starts 1200 points into the document.
    let cropOrigin = CGPoint(x: 0, y: 1200)
    let pressInsideSelection = CGPoint(x: 410, y: 1518)
    precondition(MobileInkSelectionGeometry.contains(touchRect, pressInsideSelection, padding: 0),
                 "A press inside the selection must start a move")
    precondition(MobileInkSelectionGeometry.contains(touchRect, CGPoint(x: 370, y: 1470), padding: 24))
    precondition(!MobileInkSelectionGeometry.contains(touchRect, CGPoint(x: 410, y: 1700), padding: 24))

    let viewRect = MobileInkSelectionGeometry.viewRect(touchRect, frameOrigin: cropOrigin)
    precondition(viewRect == CGRect(x: 380, y: 278, width: 60, height: 80),
                 "Subviews such as the selection bar lay out in view coordinates")
    precondition(!viewRect.contains(pressInsideSelection),
                 "The view-local rect must not be used for document-space touches")

    // Handles are hit in touch space too: deep in a scrolled document the
    // bottom-right corner is at the selection's document position.
    precondition(MobileInkSelectionGeometry.handleIndex(touchRect, CGPoint(x: 445, y: 1563), hitRadius: 28) == 7)
    precondition(MobileInkSelectionGeometry.handleIndex(touchRect, CGPoint(x: 380, y: 1478), hitRadius: 28) == 0)
    precondition(MobileInkSelectionGeometry.handleIndex(touchRect, CGPoint(x: 410, y: 1558), hitRadius: 28) == 6)
    precondition(MobileInkSelectionGeometry.handleIndex(viewRect, CGPoint(x: 445, y: 1563), hitRadius: 28) == nil,
                 "The view-local rect must not be used for handle hits either")
    precondition(MobileInkSelectionGeometry.handleIndex(touchRect, CGPoint(x: 410, y: 1700), hitRadius: 28) == nil)
    precondition(MobileInkSelectionGeometry.touchSpaceRect(bounds: [10, 10, 5, 20], scaleX: scale, scaleY: scale) == nil)
    precondition(MobileInkSelectionGeometry.touchSpaceRect(bounds: [0, 0, .infinity, 20], scaleX: scale, scaleY: scale) == nil)
    precondition(MobileInkSelectionGeometry.touchSpaceRect(bounds: [0, 0, .nan, 20], scaleX: scale, scaleY: scale) == nil)
    precondition(MobileInkSelectionGeometry.touchSpaceRect(bounds: [0, 0, 10], scaleX: scale, scaleY: scale) == nil)
    precondition(MobileInkSelectionGeometry.touchSpaceRect(bounds: bounds, scaleX: 0, scaleY: scale) == nil)
    print("selection geometry smoke passed")
  }
}
