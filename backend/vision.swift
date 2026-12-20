import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = false
let content = FileHandle.standardInput.readDataToEndOfFile()
try VNImageRequestHandler(data: content, options: [:]).perform([request])
let rows: [[String: Any]] = (request.results ?? []).compactMap { observation in
    guard let best = observation.topCandidates(1).first else { return nil }
    let rect = observation.boundingBox
    return ["text": best.string, "confidence": best.confidence,
            "box": [rect.minX, 1 - rect.maxY, rect.width, rect.height]]
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: rows))
