import CoreGraphics

/// Grid, dotted and graph paper with an explicit square size, written as
/// "grid-42", "dotted-34" or "graph-42.5": the number is how many squares fit
/// across the page. Mirrors cpp/PaperPattern.h, which draws the same paper in
/// thumbnails and exports; keep the two and Android's PaperPattern.kt in step.
struct MobileInkPaperPattern: Equatable {
  enum Kind: String { case grid, dotted, graph }

  static let acrossRange: ClosedRange<CGFloat> = 8...200
  static let graphMajorMultiple = 5

  let kind: Kind
  let across: CGFloat

  init?(_ type: String) {
    guard let dash = type.firstIndex(of: "-"), let kind = Kind(rawValue: String(type[..<dash])) else { return nil }
    let number = type[type.index(after: dash)...].split(separator: ".", omittingEmptySubsequences: false)
    guard (1...2).contains(number.count), number.allSatisfy({ part in
      (1...3).contains(part.utf8.count) && part.utf8.allSatisfy { (48...57).contains($0) }
    }), let whole = Int(number[0]) else { return nil }
    var across = CGFloat(whole)
    if number.count == 2, let decimals = Int(number[1]) {
      across += CGFloat(decimals) / [10, 100, 1000][number[1].utf8.count - 1]
    }
    guard Self.acrossRange.contains(across) else { return nil }
    self.kind = kind
    self.across = across
  }

  func axis(_ cells: CGFloat) -> MobileInkPaperAxis {
    switch kind {
    case .grid: return .lines(cells)
    case .dotted: return .dots(cells)
    case .graph: return .graph(cells)
    }
  }

  func draw(in context: CGContext, width: CGFloat, height: CGFloat, pageHeight: CGFloat, dark: Bool) {
    guard width > 0, height > 0, pageHeight > 0 else { return }
    let cell = width / across
    // Line widths are authored for the 820-unit page and follow its scale.
    let unit = width / 820
    let columns = axis(across)
    let rows = axis(pageHeight / cell)
    let dotRadius = min(4 * unit, cell * 0.055)
    let minor = CGMutablePath()
    let major = CGMutablePath()

    for page in 0..<max(1, Int((height / pageHeight).rounded())) {
      let top = CGFloat(page) * pageHeight
      for row in 0..<rows.count {
        let y = top + (rows.first + CGFloat(row)) * cell
        if kind == .dotted {
          for column in 0..<columns.count {
            // A round-capped speck is a dot; see the C++ renderer.
            let x = (columns.first + CGFloat(column)) * cell
            minor.move(to: CGPoint(x: x, y: y))
            minor.addLine(to: CGPoint(x: x + 0.01 * unit, y: y))
          }
        } else {
          let path = kind == .graph && rows.isMajor(row) ? major : minor
          path.move(to: CGPoint(x: 0, y: y))
          path.addLine(to: CGPoint(x: width, y: y))
        }
      }
    }
    if kind != .dotted {
      for column in 0..<columns.count {
        let x = (columns.first + CGFloat(column)) * cell
        let path = kind == .graph && columns.isMajor(column) ? major : minor
        path.move(to: CGPoint(x: x, y: 0))
        path.addLine(to: CGPoint(x: x, y: height))
      }
    }

    context.saveGState()
    defer { context.restoreGState() }
    func stroke(_ path: CGPath, gray: CGFloat, width: CGFloat) {
      guard !path.isEmpty else { return }
      context.setStrokeColor(red: gray, green: gray, blue: gray, alpha: 1)
      context.setLineWidth(width)
      context.addPath(path)
      context.strokePath()
    }
    if kind == .dotted {
      context.setLineCap(.round)
      stroke(minor, gray: dark ? 0.45 : 0.72, width: dotRadius * 2)
      return
    }
    stroke(minor, gray: dark ? 0.30 : 0.88, width: (kind == .graph ? 0.75 : 1) * unit)
    stroke(major, gray: dark ? 0.42 : 0.80, width: unit)
  }
}

/// Where pattern lines or dots fall along one side of a page, in squares.
struct MobileInkPaperAxis: Equatable {
  var first: CGFloat
  var count: Int
  /// Index of the first line that is a graph paper major line.
  var firstMajor = 0

  private static let sliver: CGFloat = 0.3

  private static func snapped(_ cells: CGFloat) -> CGFloat {
    let nearest = cells.rounded()
    return abs(cells - nearest) <= 0.05 ? nearest : cells
  }

  /// Squares stay square, so a side that is not a whole number of them shares
  /// the remainder between both edges, one square fewer when that would leave
  /// a sliver. Lines never sit on the page edge itself.
  static func lines(_ cells: CGFloat) -> MobileInkPaperAxis {
    let n = snapped(cells)
    var whole = n.rounded(.down)
    var margin = (n - whole) / 2
    if margin > 0, margin < sliver, whole > 1 {
      whole -= 1
      margin = (n - whole) / 2
    }
    return MobileInkPaperAxis(first: margin > 0 ? margin : 1, count: max(0, Int(margin > 0 ? whole + 1 : whole - 1)))
  }

  /// Dots sit at square corners, or half a square in when the page fits exactly.
  static func dots(_ cells: CGFloat) -> MobileInkPaperAxis {
    let n = snapped(cells)
    return n == n.rounded(.down) ? MobileInkPaperAxis(first: 0.5, count: Int(n)) : lines(n)
  }

  /// Graph paper centers its major squares and lets minor lines follow them.
  static func graph(_ cells: CGFloat) -> MobileInkPaperAxis {
    let n = snapped(cells)
    let multiple = MobileInkPaperPattern.graphMajorMultiple
    let most = (n / CGFloat(multiple)).rounded(.down)
    var offset = (n - most * CGFloat(multiple)) / 2
    let part = offset - offset.rounded(.down)
    if most > 1, part > 0.001, part < sliver { offset = (n - (most - 1) * CGFloat(multiple)) / 2 }
    let before = Int((offset + 0.001).rounded(.down))
    var axis = MobileInkPaperAxis(first: max(0, offset - CGFloat(before)), count: 0, firstMajor: before)
    if axis.first < 0.001 {
      axis.first = 1
      axis.firstMajor = before == 0 ? multiple - 1 : before - 1
    }
    axis.count = max(0, Int((n - axis.first - 0.001).rounded(.up)))
    return axis
  }

  func isMajor(_ index: Int) -> Bool {
    let multiple = MobileInkPaperPattern.graphMajorMultiple
    return index % multiple == firstMajor % multiple
  }
}
