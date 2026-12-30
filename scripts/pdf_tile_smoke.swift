import Foundation
import UIKit

@main struct PdfTileSmoke {
  static func main() throws {
    let file = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("opennotes-vector-detail-\(UUID().uuidString).pdf")
    let page = CGRect(x: 0, y: 0, width: 200, height: 200)
    let data = UIGraphicsPDFRenderer(bounds: page).pdfData { renderer in
      renderer.beginPage()
      let ctx = renderer.cgContext
      ctx.setFillColor(UIColor.white.cgColor); ctx.fill(page)
      ctx.setStrokeColor(UIColor.black.cgColor); ctx.setLineWidth(0.25)
      for i in 0..<100 { let x = CGFloat(i) * 2; ctx.move(to: CGPoint(x:x,y:0)); ctx.addLine(to: CGPoint(x:x,y:200)) }
      ctx.strokePath()
    }
    try data.write(to: file)
    defer { try? FileManager.default.removeItem(at: file) }
    let view = MobileInkBackgroundView(frame: page)
    view.layoutIfNeeded(); view.backgroundType = "pdf"
    var loaded = false
    view.onLoadingStateChanged = { loading, _ in if !loading { loaded = true } }
    view.loadPDFBackground(uri: file.absoluteString + "#page=1")
    let deadline = Date().addingTimeInterval(10)
    while !loaded && Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
    guard loaded, let pageView = view.subviews.first, let picture = pageView.subviews.first as? UIImageView,
      let tiles = pageView.subviews.last, tiles.layer is CATiledLayer else { throw NSError(domain:"pdf-tile-smoke",code:1) }
    func waitForPicture(_ code: Int) throws -> UIImage {
      let deadline = Date().addingTimeInterval(10)
      while picture.image == nil && Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
      guard let image = picture.image else { throw NSError(domain:"pdf-tile-smoke",code:code) }
      return image
    }
    let format = UIGraphicsImageRendererFormat(); format.scale = 1
    func render(scale: CGFloat) -> [UInt8] {
      red(UIGraphicsImageRenderer(size: CGSize(width:200,height:200),format:format).image { r in
        r.cgContext.scaleBy(x: scale, y: scale)
        tiles.draw(CGRect(x:0,y:0,width:200 / scale,height:200 / scale))
      })
    }
    func red(_ image: UIImage) -> [UInt8] {
      let cg = image.cgImage!
      var pixels = [UInt8](repeating:255,count:200*200*4)
      pixels.withUnsafeMutableBytes { bytes in
        let ctx = CGContext(data: bytes.baseAddress, width: 200, height: 200, bitsPerComponent: 8, bytesPerRow: 800,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.draw(cg, in: page)
      }
      return stride(from: 0, to: pixels.count, by: 4).map { pixels[$0] }
    }
    let normal = render(scale: 1), zoomed = render(scale: 4)
    let normalDark = normal.filter { $0 < 160 }.count
    let zoomDark = zoomed.filter { $0 < 160 }.count
    print("Normal PDF detail pixels: \(normalDark); zoomed detail pixels: \(zoomDark)")
    if zoomDark <= normalDark + 3000 { throw NSError(domain:"pdf-tile-smoke",code:3) }

    // Loading the page already on screen must keep its finished tiles.
    tiles.layer.displayIfNeeded()
    if tiles.layer.needsDisplay() { throw NSError(domain:"pdf-tile-smoke",code:4) }
    view.loadPDFBackground(uri: file.absoluteString + "#page=1")
    if tiles.layer.needsDisplay() { throw NSError(domain:"pdf-tile-smoke",code:5) }

    // iOS drops finished tiles at will. The whole page must be showing underneath them.
    if tiles.isOpaque || tiles.backgroundColor != .clear { throw NSError(domain:"pdf-tile-smoke",code:6) }
    if picture.frame != view.bounds { throw NSError(domain:"pdf-tile-smoke",code:7) }
    let light = red(try waitForPicture(8))
    if zip(light, normal).contains(where: { abs(Int($0) - Int($1)) > 2 }) { throw NSError(domain:"pdf-tile-smoke",code:9) }

    // Switching appearance never leaves the light picture on a dark page.
    view.isDarkMode = true
    if !tiles.layer.needsDisplay() { throw NSError(domain:"pdf-tile-smoke",code:10) }
    if picture.image != nil { throw NSError(domain:"pdf-tile-smoke",code:11) }
    let dark = red(try waitForPicture(12)), darkTiles = render(scale: 1)
    if zip(dark, darkTiles).contains(where: { abs(Int($0) - Int($1)) > 2 }) { throw NSError(domain:"pdf-tile-smoke",code:13) }
    if abs(Int(render(scale: 4).min()!) - 38) > 3 { throw NSError(domain:"pdf-tile-smoke",code:14) }

    // Unloading removes the picture along with the page.
    view.unloadPDF()
    if picture.image != nil { throw NSError(domain:"pdf-tile-smoke",code:15) }
    print("Unchanged pages keep their tiles; dropped tiles show the page underneath in light and dark")
  }
}
