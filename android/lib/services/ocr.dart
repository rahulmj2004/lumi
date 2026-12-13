import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

/// On-device text recognition (no internet, nothing uploaded).
class Ocr {
  static Future<String> readImage(String path) async {
    final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final result = await recognizer.processImage(
        InputImage.fromFilePath(path),
      );
      // Join blocks as paragraphs, lines inside a block with spaces.
      return result.blocks
          .map((b) => b.lines.map((l) => l.text).join(' '))
          .where((t) => t.trim().length > 1)
          .join('\n\n');
    } finally {
      await recognizer.close();
    }
  }
}
