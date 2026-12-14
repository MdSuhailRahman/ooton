import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import Vision

struct ScreenReading: Encodable {
    let preview: String
    let width: Int
    let height: Int
    let lines: [String]
    let labels: [String]
    let colors: String
    let ocrImage: String?
    let ocrWidth: Int
    let ocrHeight: Int
}

func thumbnail(_ source: CGImageSource, limit: Int) -> CGImage? {
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: limit
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
}

func previewJPEG(_ image: CGImage) -> String? {
    let bytes = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(bytes, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.74] as CFDictionary)
    guard CGImageDestinationFinalize(dest) else { return nil }
    return "data:image/jpeg;base64," + (bytes as Data).base64EncodedString()
}

func perform(_ request: VNRequest, on image: CGImage) -> Bool {
    do {
        try VNImageRequestHandler(cgImage: image).perform([request])
        return true
    } catch {
        request.usesCPUOnly = true
        do {
            try VNImageRequestHandler(cgImage: image).perform([request])
            return true
        } catch { return false }
    }
}

func screenColors(_ image: CGImage) -> String {
    // Count coarse RGB bins over the image. Hex swatches describe pixels objectively.
    let side = 48
    var bytes = [UInt8](repeating: 0, count: side * side * 4)
    let drawn = bytes.withUnsafeMutableBytes { memory -> Bool in
        guard let cg = CGContext(data: memory.baseAddress, width: side, height: side, bitsPerComponent: 8,
                                 bytesPerRow: side*4, space: CGColorSpaceCreateDeviceRGB(),
                                 bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
        cg.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
        return true
    }
    guard drawn else { return "" }
    var bins: [Int: [Int]] = [:]
    for i in stride(from: 0, to: bytes.count, by: 4) {
        let r = Int(bytes[i]), g = Int(bytes[i+1]), b = Int(bytes[i+2])
        let key = (r/32)*64 + (g/32)*8 + b/32
        var bin = bins[key] ?? [0, 0, 0, 0]
        bin[0] += 1; bin[1] += r; bin[2] += g; bin[3] += b
        bins[key] = bin
    }
    return bins.sorted { a, b in a.value[0] == b.value[0] ? a.key < b.key : a.value[0] > b.value[0] }
        .prefix(3).map { entry in
            let b = entry.value
            return String(format: "#%02X%02X%02X (%d%%)", b[1]/b[0], b[2]/b[0], b[3]/b[0], b[0]*100/(side*side))
        }.joined(separator: ", ")
}

@main
struct ScreenReader {
    static func main() {
        if CommandLine.arguments.dropFirst().first == "--request-capture" {
            exit(CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() ? 0 : 1)
        }
        let data = FileHandle.standardInput.readDataToEndOfFile()
        guard data.count <= 40*1024*1024, let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = thumbnail(source, limit: 2600), let small = thumbnail(source, limit: 560),
              let preview = previewJPEG(small) else { exit(2) }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let ocr = VNRecognizeTextRequest()
        ocr.recognitionLevel = .accurate
        ocr.usesLanguageCorrection = true
        ocr.automaticallyDetectsLanguage = true
        let observations = perform(ocr, on: image) ? ocr.results ?? [] : []
        let ordered = observations.sorted { a, b in
            let ra = Int((1-a.boundingBox.midY)*75), rb = Int((1-b.boundingBox.midY)*75)
            return ra == rb ? a.boundingBox.minX < b.boundingBox.minX : ra < rb
        }
        let lines = ordered.prefix(220).compactMap { item -> String? in
            guard let text = item.topCandidates(1).first, text.confidence >= 0.25 else { return nil }
            let x = ["left", "center", "right"][min(2, max(0, Int(item.boundingBox.midX*3)))]
            let y = ["top", "middle", "bottom"][min(2, max(0, Int((1-item.boundingBox.midY)*3)))]
            return "[\(y) \(x)] " + String(text.string.prefix(350))
        }
        let classifier = VNClassifyImageRequest()
        let classifications = perform(classifier, on: image) ? classifier.results ?? [] : []
        let labels = classifications.filter { $0.confidence >= 0.40 }.prefix(5).map { $0.identifier.replacingOccurrences(of: "_", with: " ") }
        let result = ScreenReading(preview: preview, width: properties?[kCGImagePropertyPixelWidth] as? Int ?? image.width,
                                   height: properties?[kCGImagePropertyPixelHeight] as? Int ?? image.height,
                                   lines: lines, labels: labels, colors: screenColors(small),
                                   ocrImage: lines.isEmpty ? previewJPEG(image) : nil,
                                   ocrWidth: image.width, ocrHeight: image.height)
        guard let output = try? JSONEncoder().encode(result) else { exit(3) }
        FileHandle.standardOutput.write(output)
    }
}
