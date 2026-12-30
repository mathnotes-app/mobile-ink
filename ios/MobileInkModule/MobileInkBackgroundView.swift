import UIKit
import QuartzCore

private func drawPdfPage(_ page: CGPDFPage, in context: CGContext, rect: CGRect) {
  let pdfRect = page.getBoxRect(.mediaBox)
  guard pdfRect.width > 0, pdfRect.height > 0 else { return }
  let scale = min(rect.width / pdfRect.width, rect.height / pdfRect.height)
  let offsetX = rect.minX + (rect.width - pdfRect.width * scale) / 2
  let offsetY = rect.minY + (rect.height - pdfRect.height * scale) / 2
  context.saveGState()
  context.translateBy(x: offsetX - pdfRect.origin.x * scale,
                      y: offsetY + pdfRect.height * scale + pdfRect.origin.y * scale)
  context.scaleBy(x: scale, y: -scale)
  context.drawPDFPage(page)
  context.restoreGState()
}

/// Blank paper as it looks on screen. PDF pages draw their blank paper in the same color.
private func screenPaperColor(dark: Bool) -> UIColor {
  dark ? UIColor(white: 0.15, alpha: 1) : .white
}

private final class PdfTileSnapshot {
  let pages: [CGPDFPage?]
  let bounds: CGRect
  let dark: Bool
  init(pages: [CGPDFPage?], bounds: CGRect, dark: Bool) {
    self.pages = pages
    self.bounds = bounds
    self.dark = dark
  }

  func hasSamePages(as other: PdfTileSnapshot) -> Bool {
    pages.count == other.pages.count && zip(pages, other.pages).allSatisfy { $0 === $1 }
  }

  func draws(sameAs other: PdfTileSnapshot) -> Bool {
    bounds == other.bounds && dark == other.dark && hasSamePages(as: other)
  }
}

private let pdfRenderLock = NSLock()

private func drawPdfSnapshot(_ snapshot: PdfTileSnapshot, in context: CGContext, rect: CGRect) {
  // Serialize background PDF rendering; the main thread never waits for it.
  pdfRenderLock.lock()
  defer { pdfRenderLock.unlock() }
  context.setFillColor(UIColor.white.cgColor)
  context.fill(rect)
  let bounds = snapshot.bounds
  let pageHeight = snapshot.pages.count > 1 ? bounds.width * (11.0 / 8.5) : bounds.height
  for (index, page) in snapshot.pages.enumerated() {
    guard let page = page else { continue }
    let pageRect = CGRect(x: bounds.minX, y: bounds.minY + CGFloat(index) * pageHeight,
                          width: bounds.width, height: pageHeight)
    if pageRect.intersects(rect) { drawPdfPage(page, in: context, rect: pageRect) }
  }
  if snapshot.dark {
    context.setBlendMode(.difference)
    context.setFillColor(UIColor(white: 0.85, alpha: 1).cgColor)
    context.fill(rect)
  }
}

private final class PdfTiledLayer: CATiledLayer {
  override class func fadeDuration() -> CFTimeInterval { 0 }
}

/// Draws the visible part of the page as sharply as the current zoom needs.
private final class PdfTiledView: UIView {
  override class var layerClass: AnyClass { PdfTiledLayer.self }
  private let snapshotLock = NSLock()
  private var snapshot: PdfTileSnapshot?

  override init(frame: CGRect) {
    super.init(frame: frame)
    configureTiles()
  }
  required init?(coder: NSCoder) {
    super.init(coder: coder)
    configureTiles()
  }

  private func configureTiles() {
    let tiles = layer as! CATiledLayer
    tiles.tileSize = CGSize(width: 512, height: 512)
    tiles.levelsOfDetail = 1
    tiles.levelsOfDetailBias = 4
    // Missing tiles must let the page picture underneath show through.
    isOpaque = false
    backgroundColor = .clear
    isUserInteractionEnabled = false
    contentScaleFactor = UIScreen.main.scale
  }

  func show(_ next: PdfTileSnapshot?) {
    snapshotLock.lock()
    snapshot = next
    snapshotLock.unlock()
    if next != nil { layer.setNeedsDisplay() }
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    snapshotLock.lock()
    let current = snapshot
    snapshotLock.unlock()
    if let current = current { drawPdfSnapshot(current, in: context, rect: rect) }
  }
}

/// PDF tiles over a picture of the whole page. iOS discards finished tiles whenever
/// it chooses and redraws them later; the picture keeps the page complete meanwhile.
private final class PdfPageView: UIView {
  private static let pictureQueue = DispatchQueue(label: "io.mathnotes.mobileink.pdf-page-picture", qos: .userInitiated)
  private static let maxPixelsPerPage: CGFloat = 1_250_000
  private static let maxPicturePixels: CGFloat = 4_000_000
  private let picture = UIImageView(frame: .zero)
  private let tiles = PdfTiledView(frame: .zero)
  private var snapshot: PdfTileSnapshot?
  private var pictureWork: DispatchWorkItem?

  override init(frame: CGRect) {
    super.init(frame: frame)
    configure()
  }
  required init?(coder: NSCoder) {
    super.init(coder: coder)
    configure()
  }

  private func configure() {
    isUserInteractionEnabled = false
    picture.contentMode = .scaleToFill
    addSubview(picture)
    addSubview(tiles)
  }

  func update(pages: [CGPDFPage?], bounds: CGRect, dark: Bool) {
    let next = PdfTileSnapshot(pages: pages, bounds: bounds, dark: dark)
    // Redrawing discards finished tiles, so an unchanged page keeps them.
    if let snapshot = snapshot, next.draws(sameAs: snapshot) { return }
    // A resized page keeps its picture until the new one is ready.
    if let old = snapshot, !(next.dark == old.dark && next.hasSamePages(as: old)) { picture.image = nil }
    snapshot = next
    picture.frame = bounds
    tiles.frame = bounds
    tiles.show(next)
    renderPicture(of: next)
  }

  func clear() {
    pictureWork?.cancel()
    pictureWork = nil
    snapshot = nil
    picture.image = nil
    tiles.show(nil)
  }

  private func renderPicture(of current: PdfTileSnapshot) {
    pictureWork?.cancel()
    pictureWork = nil
    let size = current.bounds.size
    guard size.width > 0, size.height > 0, current.pages.contains(where: { $0 != nil }) else {
      picture.image = nil
      return
    }
    let limit = min(Self.maxPicturePixels, Self.maxPixelsPerPage * CGFloat(current.pages.count))
    let format = UIGraphicsImageRendererFormat()
    format.scale = min(1, sqrt(limit / (size.width * size.height)))
    format.opaque = true
    let work = DispatchWorkItem { [weak self] in
      let image = UIGraphicsImageRenderer(bounds: current.bounds, format: format).image {
        drawPdfSnapshot(current, in: $0.cgContext, rect: current.bounds)
      }
      DispatchQueue.main.async {
        guard let self = self, self.snapshot === current else { return }
        self.picture.image = image
      }
    }
    pictureWork = work
    Self.pictureQueue.async(execute: work)
  }
}

private final class MobileInkPDFDocumentBox {
  let document: CGPDFDocument

  init(_ document: CGPDFDocument) {
    self.document = document
  }
}

private enum MobileInkPDFDocumentStore {
  static let loadQueue = DispatchQueue(
    label: "io.mathnotes.mobileink.pdf-document-load",
    qos: .userInitiated
  )

  private static let cache: NSCache<NSString, MobileInkPDFDocumentBox> = {
    let cache = NSCache<NSString, MobileInkPDFDocumentBox>()
    cache.countLimit = 4
    return cache
  }()

  static func document(for cleanUri: String) -> CGPDFDocument? {
    let key = cleanUri as NSString
    if let cached = cache.object(forKey: key)?.document {
      return cached
    }

    guard let document = makeDocument(from: cleanUri) else {
      return nil
    }

    cache.setObject(MobileInkPDFDocumentBox(document), forKey: key)
    return document
  }

  private static func makeDocument(from cleanUri: String) -> CGPDFDocument? {
    if cleanUri.hasPrefix("data:application/pdf;base64,") {
      let base64String = String(cleanUri.dropFirst("data:application/pdf;base64,".count))
      guard
        let data = Data(base64Encoded: base64String),
        let provider = CGDataProvider(data: data as CFData)
      else {
        return nil
      }
      return CGPDFDocument(provider)
    }

    if cleanUri.hasPrefix("file://") {
      if let url = URL(string: cleanUri), let document = CGPDFDocument(url as CFURL) {
        return document
      }
      let filePath = String(cleanUri.dropFirst("file://".count))
      return CGPDFDocument(URL(fileURLWithPath: filePath) as CFURL)
    }

    if cleanUri.hasPrefix("/") {
      return CGPDFDocument(URL(fileURLWithPath: cleanUri) as CFURL)
    }

    if cleanUri.hasPrefix("http://") || cleanUri.hasPrefix("https://") {
      guard
        let url = URL(string: cleanUri),
        let data = try? Data(contentsOf: url),
        let provider = CGDataProvider(data: data as CFData)
      else {
        return nil
      }
      return CGPDFDocument(provider)
    }

    return nil
  }
}

/// A view that renders various background types for the native drawing canvas
/// Supports plain, lined, grid, dotted, graph, and PDF backgrounds with caching
@available(iOS 14.0, *)
class MobileInkBackgroundView: UIView {
  private static let notebookAspectRatio: CGFloat = 11.0 / 8.5
  private static let targetPatternSpacing: CGFloat = 60
  private static let graphMajorLineMultiple = 5

  var backgroundType: String = "plain" {
    didSet {
      guard oldValue != backgroundType else { return }
      refreshPdfPage()
      setNeedsDisplay()
    }
  }
  var isDarkMode: Bool = false {
    didSet {
      guard oldValue != isDarkMode else { return }
      refreshPdfPage()
      setNeedsDisplay()
    }
  }

  // PDF state
  private var pdfDocument: CGPDFDocument?
  private var pdfPage: CGPDFPage? {
    didSet {
      refreshPdfPage()
      setNeedsDisplay()
    }
  }
  private var windowPageNumbers: [Int] = [] {
    didSet {
      refreshPdfPage()
      setNeedsDisplay()
    }
  }

  // Page caching for instant switching. Each cached CGPDFPage retains a reference
  // into the document's content stream; CoreGraphics also keeps decompressed page
  // data resident for fast re-render. On heavy notebooks under memory pressure,
  // 5 cached pages can keep ~30+ MB resident across the document. 3 still covers
  // current + prev + next so navigation stays smooth, but caps the cost during
  // long browsing sessions.
  private var pageCache: [Int: CGPDFPage] = [:]
  private let maxCachedPages = 3
  private var pageCacheOrder: [Int] = []  // LRU tracking

  // Track current state to avoid redundant loads
  private var currentPdfUri: String?
  private var currentPageNumber: Int = 1
  private var isLoadingPdf: Bool = false
  private var pdfLoadToken: UInt64 = 0

  // Callback for loading state changes
  var onLoadingStateChanged: ((Bool, Int?) -> Void)?
  private let pdfPageView = PdfPageView(frame: .zero)

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .white
    isOpaque = true
    addSubview(pdfPageView)
    pdfPageView.isHidden = true
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    backgroundColor = .white
    isOpaque = true
    addSubview(pdfPageView)
    pdfPageView.isHidden = true
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if pdfPageView.frame != bounds {
      pdfPageView.frame = bounds
      refreshPdfPage()
    }
  }

  private func refreshPdfPage() {
    let visible = backgroundType == "pdf"
    pdfPageView.isHidden = !visible
    guard visible else { pdfPageView.clear(); return }
    let pages = windowPageNumbers.count > 1
      ? windowPageNumbers.map { pageCache[$0] ?? pdfDocument?.page(at: $0) }
      : [pdfPage]
    pdfPageView.update(pages: pages, bounds: bounds, dark: isDarkMode)
  }

  /// Clear all PDF state (call when switching files)
  func unloadPDF() {
    if !Thread.isMainThread {
      DispatchQueue.main.async { [weak self] in
        self?.unloadPDF()
      }
      return
    }

    pdfLoadToken &+= 1
    resetPdfState(clearCurrentUri: true)
  }

  private func resetPdfState(clearCurrentUri: Bool) {
    pdfDocument = nil
    pdfPage = nil
    pageCache.removeAll()
    pageCacheOrder.removeAll()
    isLoadingPdf = false
    if clearCurrentUri {
      currentPdfUri = nil
      currentPageNumber = 1
    }
    windowPageNumbers = []
  }

  private func completePdfLoad(_ isLoading: Bool, pageNumber: Int?) {
    self.isLoadingPdf = isLoading
    onLoadingStateChanged?(isLoading, pageNumber)
  }

  private func failPdfLoad(requestToken: UInt64, uri: String, pageNumber: Int, reason: String) {
    guard requestToken == pdfLoadToken else {
      print("[MobileInkBackgroundView] Ignoring stale PDF failure for token \(requestToken): \(reason)")
      return
    }

    print("[MobileInkBackgroundView] PDF load failed for \(uri) page \(pageNumber): \(reason)")
    completePdfLoad(false, pageNumber: pageNumber)
    resetPdfState(clearCurrentUri: true)
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else {
      print("MobileInkBackgroundView: No graphics context available")
      return
    }

    let dark = isDarkMode
    // Fill background based on theme
    context.setFillColor(screenPaperColor(dark: dark).cgColor)
    context.fill(rect)

    // Draw pattern based on type
    switch backgroundType {
    case "lined", "lined-narrow", "lined-compact":
      drawLinedBackground(in: context, rect: rect, dark: dark)
    case let type where Self.customLineCount(type) != nil:
      drawLinedBackground(in: context, rect: rect, dark: dark)
    case "grid":
      drawGridBackground(in: context, rect: rect, dark: dark)
    case "dotted":
      drawDottedBackground(in: context, rect: rect, dark: dark)
    case "graph":
      drawGraphBackground(in: context, rect: rect, dark: dark)
    case let type where MobileInkPaperPattern(type) != nil:
      drawSizedPattern(in: context, rect: rect, dark: dark)
    case "pdf":
      break // The tiled child renders visible PDF regions at the zoom scale.
    default:
      break // plain - just background color
    }
  }

  // MARK: - Background Patterns

  private func resolvedSinglePageHeight(for rect: CGRect) -> CGFloat {
    guard rect.width > 0, rect.height > 0 else {
      return max(rect.height, 1)
    }

    let inferredSinglePageHeight = rect.width * Self.notebookAspectRatio
    let stackedPageCount = max(1, Int(round(rect.height / inferredSinglePageHeight)))
    return rect.height / CGFloat(stackedPageCount)
  }

  private func resolvedPatternSpacing(
    for rect: CGRect,
    targetSpacing: CGFloat = MobileInkBackgroundView.targetPatternSpacing,
    requiredLineMultiple: Int = 1
  ) -> CGFloat {
    let singlePageHeight = resolvedSinglePageHeight(for: rect)
    guard singlePageHeight > 0 else {
      return targetSpacing
    }

    let rawLineCount = max(1, Int(round(singlePageHeight / targetSpacing)))
    let adjustedLineCount: Int
    if requiredLineMultiple > 1 {
      let roundedMultiple = Int(
        round(Double(rawLineCount) / Double(requiredLineMultiple))
      ) * requiredLineMultiple
      adjustedLineCount = max(requiredLineMultiple, roundedMultiple)
    } else {
      adjustedLineCount = rawLineCount
    }

    return singlePageHeight / CGFloat(max(1, adjustedLineCount))
  }

  private static func customLineCount(_ type: String) -> Int? {
    let prefix = "lined-custom-"
    guard type.hasPrefix(prefix) else { return nil }
    let suffix = String(type.dropFirst(prefix.count))
    guard suffix.count == 2, let count = Int(suffix), (12...60).contains(count), String(count) == suffix else { return nil }
    return count
  }

  private func drawLinedBackground(in context: CGContext, rect: CGRect, dark: Bool) {
    if dark {
      context.setStrokeColor(UIColor(red: 0.30, green: 0.30, blue: 0.30, alpha: 1.0).cgColor)
    } else {
      context.setStrokeColor(UIColor(red: 0.88, green: 0.88, blue: 0.88, alpha: 1.0).cgColor)
    }
    context.setLineWidth(1.0)

    let pageHeight = resolvedSinglePageHeight(for: rect)
    let targetSpacing: CGFloat = Self.customLineCount(backgroundType).map { pageHeight / CGFloat($0) } ??
      (backgroundType == "lined-narrow" ? pageHeight / 24 :
      backgroundType == "lined-compact" ? pageHeight / 36 : Self.targetPatternSpacing)
    let lineSpacing = resolvedPatternSpacing(for: rect, targetSpacing: targetSpacing)
    let numberOfLines = Int(ceil(rect.height / lineSpacing)) + 1

    for i in 0...numberOfLines {
      let y = CGFloat(i) * lineSpacing
      if y <= rect.height {
        context.move(to: CGPoint(x: 0, y: y))
        context.addLine(to: CGPoint(x: rect.width, y: y))
        context.strokePath()
      }
    }
  }

  private func drawGridBackground(in context: CGContext, rect: CGRect, dark: Bool) {
    if dark {
      context.setStrokeColor(UIColor(red: 0.30, green: 0.30, blue: 0.30, alpha: 1.0).cgColor)
    } else {
      context.setStrokeColor(UIColor(red: 0.88, green: 0.88, blue: 0.88, alpha: 1.0).cgColor)
    }
    context.setLineWidth(1.0)

    let spacing = resolvedPatternSpacing(for: rect)

    // Vertical lines
    let vLineCount = Int(rect.width / spacing) + 1
    for i in 0...vLineCount {
      let x = CGFloat(i) * spacing
      context.move(to: CGPoint(x: x, y: 0))
      context.addLine(to: CGPoint(x: x, y: rect.height))
      context.strokePath()
    }

    // Horizontal lines
    let hLineCount = Int(rect.height / spacing) + 1
    for i in 0...hLineCount {
      let y = CGFloat(i) * spacing
      context.move(to: CGPoint(x: 0, y: y))
      context.addLine(to: CGPoint(x: rect.width, y: y))
      context.strokePath()
    }
  }

  private func drawDottedBackground(in context: CGContext, rect: CGRect, dark: Bool) {
    if dark {
      context.setFillColor(UIColor(red: 0.30, green: 0.30, blue: 0.30, alpha: 1.0).cgColor)
    } else {
      context.setFillColor(UIColor(red: 0.88, green: 0.88, blue: 0.88, alpha: 1.0).cgColor)
    }

    let spacing = resolvedPatternSpacing(for: rect)
    let dotRadius: CGFloat = 4  // Larger, more visible dots

    let hDotCount = Int(rect.width / spacing) + 1
    let vDotCount = Int(ceil(rect.height / spacing)) + 1

    for i in 0...hDotCount {
      for j in 0...vDotCount {
        let x = CGFloat(i) * spacing
        let y = CGFloat(j) * spacing

        if y <= rect.height {
          context.fillEllipse(in: CGRect(x: x - dotRadius, y: y - dotRadius,
                                        width: dotRadius * 2, height: dotRadius * 2))
        }
      }
    }
  }

  private func drawGraphBackground(in context: CGContext, rect: CGRect, dark: Bool) {
    // Minor grid
    if dark {
      context.setStrokeColor(UIColor(red: 0.22, green: 0.22, blue: 0.22, alpha: 1.0).cgColor)
    } else {
      context.setStrokeColor(UIColor(red: 0.94, green: 0.94, blue: 0.94, alpha: 1.0).cgColor)
    }
    context.setLineWidth(0.5)

    let minorSpacing = resolvedPatternSpacing(
      for: rect,
      requiredLineMultiple: Self.graphMajorLineMultiple
    )

    // Minor vertical lines
    let vMinorCount = Int(rect.width / minorSpacing) + 1
    for i in 0...vMinorCount {
      let x = CGFloat(i) * minorSpacing
      context.move(to: CGPoint(x: x, y: 0))
      context.addLine(to: CGPoint(x: x, y: rect.height))
      context.strokePath()
    }

    // Minor horizontal lines
    let hMinorCount = Int(rect.height / minorSpacing) + 1
    for i in 0...hMinorCount {
      let y = CGFloat(i) * minorSpacing
      context.move(to: CGPoint(x: 0, y: y))
      context.addLine(to: CGPoint(x: rect.width, y: y))
      context.strokePath()
    }

    // Major grid
    if dark {
      context.setStrokeColor(UIColor(red: 0.35, green: 0.35, blue: 0.35, alpha: 1.0).cgColor)
    } else {
      context.setStrokeColor(UIColor(red: 0.80, green: 0.80, blue: 0.80, alpha: 1.0).cgColor)
    }
    context.setLineWidth(1.0)

    let majorSpacing = minorSpacing * CGFloat(Self.graphMajorLineMultiple)

    // Major vertical lines
    let vMajorCount = Int(rect.width / majorSpacing) + 1
    for i in 0...vMajorCount {
      let x = CGFloat(i) * majorSpacing
      context.move(to: CGPoint(x: x, y: 0))
      context.addLine(to: CGPoint(x: x, y: rect.height))
      context.strokePath()
    }

    // Major horizontal lines
    let hMajorCount = Int(rect.height / majorSpacing) + 1
    for i in 0...hMajorCount {
      let y = CGFloat(i) * majorSpacing
      context.move(to: CGPoint(x: 0, y: y))
      context.addLine(to: CGPoint(x: rect.width, y: y))
      context.strokePath()
    }
  }

  private func drawSizedPattern(in context: CGContext, rect: CGRect, dark: Bool) {
    MobileInkPaperPattern(backgroundType)?.draw(
      in: context, width: rect.width, height: rect.height,
      pageHeight: resolvedSinglePageHeight(for: rect), dark: dark
    )
  }

  // MARK: - PDF Rendering

  private func drawPDFBackground(in context: CGContext, rect: CGRect, pdfPage: CGPDFPage) {
    drawPdfPage(pdfPage, in: context, rect: rect)
  }

  private func drawPDFWindowBackground(in context: CGContext, rect: CGRect) {
    let slotHeight = rect.width * (11.0 / 8.5)

    for (index, pageNumber) in windowPageNumbers.enumerated() {
      guard let page = pageCache[pageNumber] ?? pdfDocument?.page(at: pageNumber) else {
        continue
      }

      let slotRect = CGRect(
        x: rect.origin.x,
        y: rect.origin.y + CGFloat(index) * slotHeight,
        width: rect.width,
        height: slotHeight
      )
      drawPDFBackground(in: context, rect: slotRect, pdfPage: page)
    }
  }

  // MARK: - Public API

  /// Draw background into any context (for exports)
  func drawIntoContext(_ context: CGContext, rect: CGRect) {
    context.saveGState()

    let dark = false // Export keeps the authored light paper and pattern colors.
    // Fill background based on theme
    if dark {
      context.setFillColor(UIColor(red: 0.15, green: 0.15, blue: 0.15, alpha: 1.0).cgColor)
    } else {
      context.setFillColor(UIColor.white.cgColor)
    }
    context.fill(rect)

    // Draw pattern based on type
    switch backgroundType {
    case "lined", "lined-narrow", "lined-compact":
      drawLinedBackground(in: context, rect: rect, dark: dark)
    case let type where Self.customLineCount(type) != nil:
      drawLinedBackground(in: context, rect: rect, dark: dark)
    case "grid":
      drawGridBackground(in: context, rect: rect, dark: dark)
    case "dotted":
      drawDottedBackground(in: context, rect: rect, dark: dark)
    case "graph":
      drawGraphBackground(in: context, rect: rect, dark: dark)
    case let type where MobileInkPaperPattern(type) != nil:
      drawSizedPattern(in: context, rect: rect, dark: dark)
    case "pdf":
      if windowPageNumbers.count > 1 {
        drawPDFWindowBackground(in: context, rect: rect)
      } else if let pdfPage = pdfPage {
        drawPDFBackground(in: context, rect: rect, pdfPage: pdfPage)
      }
    default:
      break // plain - just background color
    }

    context.restoreGState()
  }

  func loadPDFBackground(uri: String?) {
    if !Thread.isMainThread {
      DispatchQueue.main.async { [weak self] in
        self?.loadPDFBackground(uri: uri)
      }
      return
    }

    pdfLoadToken &+= 1
    let requestToken = pdfLoadToken

    guard let uri = uri, !uri.isEmpty else {
      resetPdfState(clearCurrentUri: true)
      return
    }

    // Parse page number from URI fragment (#page=N)
    var pageNumber = 1
    var requestedPageNumbers: [Int] = []
    var cleanUri = uri

    if let hashIndex = uri.firstIndex(of: "#") {
      let fragment = String(uri[uri.index(after: hashIndex)...])
      if fragment.hasPrefix("page="), let pageStr = fragment.split(separator: "=").last, let num = Int(pageStr) {
        pageNumber = num
        requestedPageNumbers = [num]
      } else if fragment.hasPrefix("pages=") {
        requestedPageNumbers = fragment
          .dropFirst("pages=".count)
          .split(separator: ",")
          .compactMap { Int($0) }
          .filter { $0 > 0 }
        if let firstPageNumber = requestedPageNumbers.first {
          pageNumber = firstPageNumber
        }
      }
      cleanUri = String(uri[..<hashIndex])
    }

    if requestedPageNumbers.isEmpty {
      requestedPageNumbers = [pageNumber]
    }

    // Check if we already have this page cached
    if cleanUri == currentPdfUri, let cachedPage = pageCache[pageNumber] {
      completePdfLoad(false, pageNumber: pageNumber)
      pdfPage = cachedPage
      currentPageNumber = pageNumber
      windowPageNumbers = requestedPageNumbers
      preloadPages(requestedPageNumbers)
      updateCacheOrder(pageNumber)
      preloadAdjacentPages(around: pageNumber, requestToken: requestToken)
      return
    }

    // Check if same document, just different page
    if cleanUri == currentPdfUri, let document = pdfDocument {
      let validPageNumber = min(max(pageNumber, 1), max(document.numberOfPages, 1))
      if let page = getOrCachePage(validPageNumber, from: document) {
        completePdfLoad(false, pageNumber: validPageNumber)
        pdfPage = page
        currentPageNumber = validPageNumber
        windowPageNumbers = requestedPageNumbers
        preloadPages(requestedPageNumbers)
        preloadAdjacentPages(around: validPageNumber, requestToken: requestToken)
      } else {
        failPdfLoad(
          requestToken: requestToken,
          uri: cleanUri,
          pageNumber: validPageNumber,
          reason: "requested_page_not_found"
        )
      }
      return
    }

    // New document - load async
    loadPDFAsync(
      cleanUri: cleanUri,
      pageNumber: pageNumber,
      requestedPageNumbers: requestedPageNumbers,
      requestToken: requestToken
    )
  }

  // MARK: - PDF Loading

  private func loadPDFAsync(
    cleanUri: String,
    pageNumber: Int,
    requestedPageNumbers: [Int],
    requestToken: UInt64
  ) {
    completePdfLoad(true, pageNumber: pageNumber)

    MobileInkPDFDocumentStore.loadQueue.async {
      let document = MobileInkPDFDocumentStore.document(for: cleanUri)

      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        guard requestToken == self.pdfLoadToken else {
          print("[MobileInkBackgroundView] Dropping stale PDF load for token \(requestToken)")
          return
        }
        guard let document = document else {
          self.failPdfLoad(
            requestToken: requestToken,
            uri: cleanUri,
            pageNumber: pageNumber,
            reason: "pdf_document_unavailable"
          )
          return
        }
        self.processPDFDocument(
          document,
          pageNumber: pageNumber,
          requestedPageNumbers: requestedPageNumbers,
          uri: cleanUri,
          requestToken: requestToken
        )
      }
    }
  }

  private func processPDFDocument(
    _ document: CGPDFDocument,
    pageNumber: Int,
    requestedPageNumbers: [Int],
    uri: String,
    requestToken: UInt64
  ) {
    guard requestToken == pdfLoadToken else {
      print("[MobileInkBackgroundView] Ignoring stale PDF process request for token \(requestToken)")
      return
    }

    // Clear old cache if switching documents
    if uri != currentPdfUri {
      pageCache.removeAll()
      pageCacheOrder.removeAll()
    }

    // Store document and update state
    pdfDocument = document
    currentPdfUri = uri
    currentPageNumber = pageNumber
    windowPageNumbers = requestedPageNumbers

    let totalPages = document.numberOfPages
    guard totalPages > 0 else {
      failPdfLoad(
        requestToken: requestToken,
        uri: uri,
        pageNumber: pageNumber,
        reason: "pdf_document_has_no_pages"
      )
      return
    }

    // Get and cache the requested page
    let validPageNumber = min(max(pageNumber, 1), totalPages)
    if let page = getOrCachePage(validPageNumber, from: document) {
      pdfPage = page
      completePdfLoad(false, pageNumber: validPageNumber)
    } else {
      failPdfLoad(
        requestToken: requestToken,
        uri: uri,
        pageNumber: validPageNumber,
        reason: "requested_page_not_found"
      )
      return
    }

    // Preload adjacent pages
    preloadPages(requestedPageNumbers)
    preloadAdjacentPages(around: validPageNumber, requestToken: requestToken)
  }

  // MARK: - Page Caching

  private func getOrCachePage(_ pageNumber: Int, from document: CGPDFDocument) -> CGPDFPage? {
    if let cached = pageCache[pageNumber] {
      updateCacheOrder(pageNumber)
      return cached
    }

    guard let page = document.page(at: pageNumber) else { return nil }

    // Add to cache
    pageCache[pageNumber] = page
    pageCacheOrder.append(pageNumber)

    // Evict oldest if over limit
    while pageCacheOrder.count > maxCachedPages {
      if let oldest = pageCacheOrder.first {
        pageCache.removeValue(forKey: oldest)
        pageCacheOrder.removeFirst()
      }
    }

    return page
  }

  private func updateCacheOrder(_ pageNumber: Int) {
    if let index = pageCacheOrder.firstIndex(of: pageNumber) {
      pageCacheOrder.remove(at: index)
      pageCacheOrder.append(pageNumber)
    }
  }

  private func preloadAdjacentPages(around pageNumber: Int, requestToken: UInt64) {
    guard requestToken == pdfLoadToken else { return }
    guard let document = pdfDocument else { return }

    let totalPages = document.numberOfPages
    let pagesToPreload = [pageNumber - 1, pageNumber + 1]
      .filter { $0 >= 1 && $0 <= totalPages && pageCache[$0] == nil }

    guard !pagesToPreload.isEmpty else { return }

    for num in pagesToPreload {
      _ = getOrCachePage(num, from: document)
    }
  }

  /// Preload specific pages (called from React)
  func preloadPages(_ pageNumbers: [Int]) {
    if !Thread.isMainThread {
      DispatchQueue.main.async { [weak self] in
        self?.preloadPages(pageNumbers)
      }
      return
    }

    guard let document = pdfDocument else { return }

    let totalPages = document.numberOfPages
    let validPages = pageNumbers.filter { $0 >= 1 && $0 <= totalPages && pageCache[$0] == nil }

    guard !validPages.isEmpty else { return }

    for num in validPages {
      _ = getOrCachePage(num, from: document)
    }
  }
}
