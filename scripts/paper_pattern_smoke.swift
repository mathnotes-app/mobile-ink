import CoreGraphics
import Foundation

// The page view and the C++ renderer behind thumbnails and exports must place
// the same lines, so ink written on a square stays on it everywhere.
@_silgen_name("paperPatternFixture")
private func cppAxis(_ type: UnsafePointer<CChar>, _ cells: Float, _ first: UnsafeMutablePointer<Float>,
                     _ count: UnsafeMutablePointer<Int32>, _ major: UnsafeMutablePointer<Int32>) -> Float

@main
struct PaperPatternSmoke {
  static func main() {
    var checked = 0
    for name in ["grid", "dotted", "graph"] {
      for suffix in ["8", "21", "21.59", "33.071", "34", "42", "43.18", "42.5", "200", "7", "201", "", "4x", "42.", ".5",
                     "42.1234", "0042", "-42", "42.5.1", "\u{0664}\u{0662}"] {
        let type = "\(name)-\(suffix)"
        let pattern = MobileInkPaperPattern(type)
        var first: Float = 0, count: Int32 = 0, major: Int32 = 0
        let across = type.withCString { cppAxis($0, 0, &first, &count, &major) }
        precondition((pattern == nil) == (across == 0), "\(type) parses differently")
        guard let pattern = pattern else { continue }
        precondition(abs(Float(pattern.across) - across) < 0.001, "\(type) size differs")
        for ratio in stride(from: 0.4, through: 2.6, by: 0.013) {
          let cells = Float(pattern.across) * Float(ratio)
          _ = type.withCString { cppAxis($0, cells, &first, &count, &major) }
          // Exact thresholds may round differently between Float and CGFloat.
          let axis = pattern.axis(CGFloat(cells))
          if axis.count != Int(count) || abs(Float(axis.first) - first) > 0.002 || (name == "graph" && axis.firstMajor != Int(major)) {
            let nudged = [cells - 0.0005, cells + 0.0005].map { pattern.axis(CGFloat($0)) }
            precondition(nudged.contains { $0.count == Int(count) && abs(Float($0.first) - first) < 0.002 },
                         "\(type) at \(cells) squares: \(axis) differs from \(first) x \(count), major \(major)")
          }
          precondition(axis.first > 0 && axis.first + CGFloat(axis.count - 1) < CGFloat(cells), "\(type) leaves the page")
          checked += 1
        }
      }
    }
    precondition(MobileInkPaperPattern("grid") == nil && MobileInkPaperPattern("lined-42") == nil)
    print("Paper pattern geometry matches in \(checked) layouts")
  }
}
