import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Counts the fingers on the canvas without taking part in the gesture. The
/// canvas is single-touch, so on its own it never learns that a finger stroke
/// is really the first finger of a two- or three-finger tap.
final class MobileInkFingerObserver: UIGestureRecognizer {
  private var fingers = Set<UITouch>()
  private let onSecondFinger: () -> Void

  var fingerCount: Int { fingers.count }

  init(onSecondFinger: @escaping () -> Void) {
    self.onSecondFinger = onSecondFinger
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
  }

  override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    let before = fingers.count
    fingers.formUnion(touches.filter { $0.type != .pencil })
    if before < 2, fingers.count >= 2 { onSecondFinger() }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { release(touches) }
  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { release(touches) }

  private func release(_ touches: Set<UITouch>) {
    fingers.subtract(touches)
    if fingers.isEmpty { state = .failed }
  }

  override func reset() {
    super.reset()
    fingers.removeAll()
  }
}
