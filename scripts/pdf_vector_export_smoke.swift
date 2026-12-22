import CoreGraphics
import CoreText
import Foundation

@_silgen_name("writePdfExportInkFixture")
private func writeInkFixture(_ destination: UnsafePointer<CChar>, _ textured: Bool) -> Bool

@main
struct PdfExportSmoke {
  static func main() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: root) }

    let original = root.appendingPathComponent("source.pdf")
    var media = CGRect(x: 0, y: 0, width: 612, height: 792)
    let context = CGContext(original as CFURL, mediaBox: &media, nil)!
    let label = NSAttributedString(string: "Electrical plan A-102", attributes: [
      NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 6, nil),
    ])
    context.beginPDFPage(nil)
    context.textPosition = CGPoint(x: 70, y: 700)
    CTLineDraw(CTLineCreateWithAttributedString(label), context)
    context.endPDFPage()
    // A second, A4 source page for the per-page sheet sizes below.
    var a4 = CGRect(x: 0, y: 0, width: 595.28, height: 841.89)
    context.beginPDFPage([kCGPDFContextMediaBox as String: Data(bytes: &a4, count: MemoryLayout<CGRect>.size)] as CFDictionary)
    context.endPDFPage()
    context.closePDF()

    func ink(textured: Bool) throws -> [String: Any] {
      let url = root.appendingPathComponent(textured ? "crayon.bin" : "pen.bin")
      precondition(url.path.withCString { writeInkFixture($0, textured) })
      let data = try Data(contentsOf: url).base64EncodedString()
      return ["kind": "ink", "drawing": "{\"pages\":{\"0\":\"\(data)\"}}"]
    }
    let text: [String: Any] = ["kind": "text", "text": "Check circuit 4", "color": "#242424",
                                "fontSize": 14, "x": 70, "y": 280, "width": 400, "height": 55]
    let writer = try MobileInkPdfWriter(output: root.appendingPathComponent("export.pdf"), sourceUri: original.absoluteString)
    try writer.append(["width": 612, "height": 792, "density": 2, "pdfPage": 1, "layers": [try ink(textured: false), text]])
    try writer.append(["width": 612, "height": 792, "density": 2, "paper": "dotted", "layers": [try ink(textured: true)]])
    // Explicit paper sizes print at exactly that size; integer canvas heights
    // that match the paper's shape fill it with no margin.
    try writer.append(["width": 1640, "height": 2320, "density": 2, "paper": "lined",
                       "sheet": ["width": 595.28, "height": 841.89], "layers": []])
    try writer.append(["width": 1640, "height": 2122, "density": 2, "paper": "plain",
                       "sheet": ["width": 612, "height": 792], "layers": []])
    // "source" keeps an imported page's own size: a canvas of the page's shape
    // prints at exactly the media box, and a Letter-shaped canvas holding an
    // A4 page grows the sheet around it so margin ink is never clipped.
    try writer.append(["width": 1640, "height": 2320, "density": 2, "pdfPage": 2, "sheet": "source", "layers": []])
    try writer.append(["width": 1640, "height": 2122, "density": 2, "pdfPage": 2, "sheet": "source", "layers": []])
    // Sized paper is vector too; dots are specks with round caps.
    try writer.append(["width": 1640, "height": 2320, "density": 2, "paper": "dotted-42",
                       "sheet": ["width": 595.28, "height": 841.89], "layers": []])
    for invalid: Any in [["width": 0, "height": 792], ["width": 612, "height": 99999], "letter"] {
      do {
        try writer.append(["width": 612, "height": 792, "density": 2, "paper": "plain", "sheet": invalid, "layers": []])
        preconditionFailure("invalid sheet \(invalid) was accepted")
      } catch MobileInkPdfError.invalidPage {}
    }
    do {
      try writer.append(["width": 612, "height": 792, "density": 2, "paper": "plain", "sheet": "source", "layers": []])
      preconditionFailure("source sheet without a PDF page was accepted")
    } catch MobileInkPdfError.invalidPage {}
    let output = try writer.finish()
    let pdf = CGPDFDocument(output as CFURL)!
    precondition(pdf.numberOfPages == 7)
    func mediaBox(_ number: Int) -> CGRect { pdf.page(at: number)!.getBoxRect(.mediaBox) }
    func near(_ value: CGFloat, _ expected: CGFloat) -> Bool { abs(value - expected) < 0.01 }
    precondition(near(mediaBox(1).width, 612) && near(mediaBox(1).height, 792), "default sheet stays US Letter")
    precondition(near(mediaBox(3).width, 595.28) && near(mediaBox(3).height, 841.89), "A4 sheet is exact: \(mediaBox(3))")
    precondition(near(mediaBox(4).width, 612) && near(mediaBox(4).height, 792), "Letter sheet is exact: \(mediaBox(4))")
    precondition(near(mediaBox(5).width, 595.28) && near(mediaBox(5).height, 841.89), "source page keeps A4: \(mediaBox(5))")
    let grown = mediaBox(6)
    precondition(near(grown.height, 841.89) && grown.width > 595.28 + 20, "source sheet grows around a differently shaped canvas: \(grown)")
    let dots = CGContext(data: nil, width: 1640, height: 2320, bitsPerComponent: 8, bytesPerRow: 1640,
                         space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    dots.setFillColor(gray: 1, alpha: 1)
    dots.fill(CGRect(x: 0, y: 0, width: 1640, height: 2320))
    dots.scaleBy(x: 1640 / 595.28, y: 2320 / 841.89)
    dots.drawPDFPage(pdf.page(at: 7)!)
    let dotPixels = dots.data!.assumingMemoryBound(to: UInt8.self)
    let firstRow = Int((0.7 * 1640 / 42).rounded())  // A4 is 59.4 squares tall: 0.7 above and below.
    var dotCount = 0, inDot = false
    for x in 0..<1640 {
      let ink = dotPixels[firstRow * 1640 + x] < 215
      if ink && !inDot { dotCount += 1 }
      inDot = ink
    }
    precondition(dotCount == 42, "dotted paper exports \(dotCount) of 42 dots in its first row")
    let page = pdf.page(at: 1)!
    let rendered = CGContext(data: nil, width: 612, height: 792, bitsPerComponent: 8, bytesPerRow: 4 * 612,
                             space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    rendered.setFillColor(gray: 1, alpha: 1)
    rendered.fill(media)
    rendered.drawPDFPage(page)
    let pixels = rendered.data!.assumingMemoryBound(to: UInt8.self)
    precondition(pixels[(218 * 612 + 115) * 4] < 40, "pen ink is missing or misplaced")
    precondition(pixels[(218 * 612 + 260) * 4] > 245, "pixel eraser hole is missing")

    func poppler(_ program: String, _ arguments: [String]) throws -> String {
      let command = Process()
      command.executableURL = URL(fileURLWithPath: "/usr/bin/env")
      command.arguments = [program] + arguments
      let pipe = Pipe()
      command.standardOutput = pipe
      try command.run()
      let data = pipe.fileHandleForReading.readDataToEndOfFile()
      command.waitUntilExit()
      precondition(command.terminationStatus == 0)
      return String(decoding: data, as: UTF8.self)
    }
    let extracted = try poppler("pdftotext", ["-f", "1", "-l", "1", output.path, "-"])
    precondition(extracted.contains("Electrical plan A-102") && extracted.contains("Check circuit 4"))
    let images = try poppler("pdfimages", ["-list", output.path])
    let imagePages = images.split(separator: "\n").dropFirst(2).compactMap { $0.split(separator: " ").first }
    precondition(!imagePages.isEmpty && imagePages.allSatisfy { $0 == "2" },
                 "only the intrinsic crayon texture should be a bitmap: \(images)")
    print("PDF preserves original and added text, pen geometry and erased areas; crayon texture stays isolated; sheet sizes are exact")
  }
}
