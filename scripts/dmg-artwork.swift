// Usage: swift scripts/dmg-artwork.swift public/art/ooton-glass.png build/dmg-background.png
import AppKit
import Foundation

guard CommandLine.arguments.count == 3,
      let logo = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1080, pixelsHigh: 680,
                                    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
      let context = NSGraphicsContext(bitmapImageRep: bitmap) else { exit(1) }
let size = NSSize(width: 540, height: 340)
bitmap.size = size
NSGraphicsContext.current = context
let cg = context.cgContext
cg.scaleBy(x: 2, y: 2)
NSColor(calibratedWhite: 0.055, alpha: 1).setFill()
NSBezierPath(rect: NSRect(origin: .zero, size: size)).fill()

let colors = [CGColor(gray: 0.18, alpha: 1), CGColor(gray: 0.052, alpha: 1)] as CFArray
let light = CGGradient(colorsSpace: CGColorSpaceCreateDeviceGray(), colors: colors, locations: [0, 1])!
cg.drawRadialGradient(light, startCenter: CGPoint(x: 269, y: 255), startRadius: 0,
                       endCenter: CGPoint(x: 268, y: 207), endRadius: 296,
                       options: [.drawsAfterEndLocation])
let scale = min(150 / logo.size.width, 104 / logo.size.height)
let w = logo.size.width * scale, h = logo.size.height * scale
logo.draw(in: NSRect(x: (540-w)/2, y: 256-h/2, width: w, height: h),
          from: .zero, operation: .sourceOver, fraction: 1)

// Finder places its two file icons over these endpoints. The visible arc and
// arrowhead sit in the free space between the icons.
let arrow = NSBezierPath()
arrow.move(to: NSPoint(x:165, y:145))
arrow.curve(to:NSPoint(x:375,y:145), controlPoint1:NSPoint(x:225,y:181), controlPoint2:NSPoint(x:315,y:181))
NSColor(white:0.83,alpha:0.65).setStroke()
arrow.lineWidth = 1.15
arrow.stroke()
let head = NSBezierPath()
head.move(to: NSPoint(x:307,y:177))
head.line(to: NSPoint(x:315,y:169))
head.line(to: NSPoint(x:305,y:165))
head.lineWidth = 1.5
head.lineJoinStyle = .round
head.stroke()

// Finder supplies the filenames. A neutral field keeps both its light and
// dark text readable over the studio background.
NSColor(srgbRed: 0.46, green: 0.46, blue: 0.47, alpha: 1).setFill()
for (center, width) in [(165.0, 92.0), (375.0, 114.0)] {
    let frame = NSRect(x: center - width / 2, y: 340 - 244 - 11, width: width, height: 22)
    NSBezierPath(roundedRect: frame, xRadius: 11, yRadius: 11).fill()
}

let label = "Drag OOton to Applications to install" as NSString
let style: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 16, weight: .medium),
    .foregroundColor: NSColor(white: 0.95, alpha: 1)
]
// A 340-point Finder window can expose only the top 278 points of its canvas.
let textSize = label.size(withAttributes: style)
label.draw(at: NSPoint(x: (size.width - textSize.width) / 2, y: size.height - 264 - textSize.height / 2),
           withAttributes: style)
context.flushGraphics()
guard let png = bitmap.representation(using:.png,properties:[:]) else { exit(1) }
try png.write(to:URL(fileURLWithPath:CommandLine.arguments[2]),options:.atomic)
