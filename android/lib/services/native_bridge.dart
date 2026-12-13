import 'package:flutter/services.dart';

/// A request coming from the floating bubble, the text-selection menu or a screen scan.
class LumiRequest {
  final String type; // text | image | notice
  final String? text;
  final String? uri; // notice: content:// address of a PDF or picture
  final String? imagePath;
  final String
  source; // selection | screen | menu | scan | paste | camera | gallery
  const LumiRequest({
    required this.type,
    this.text,
    this.uri,
    this.imagePath,
    required this.source,
  });

  static LumiRequest? fromMap(Object? raw) {
    if (raw is! Map) return null;
    final type = raw['type'] as String?;
    if (type == null) return null;
    return LumiRequest(
      type: type,
      text: raw['text'] as String?,
      uri: raw['uri'] as String?,
      imagePath: raw['image'] as String?,
      source: (raw['source'] as String?) ?? 'menu',
    );
  }
}

class NativeBridge {
  static const _ch = MethodChannel('lumi/native');

  static void listen(void Function(LumiRequest r) onRequest) {
    _ch.setMethodCallHandler((call) async {
      if (call.method == 'onRequest') {
        final r = LumiRequest.fromMap(call.arguments);
        if (r != null) onRequest(r);
      }
    });
  }

  static Future<LumiRequest?> takePending() async =>
      LumiRequest.fromMap(await _ch.invokeMethod('takePendingRequest'));

  static Future<bool> serviceEnabled() async =>
      (await _ch.invokeMethod<bool>('isServiceEnabled')) ?? false;

  static Future<bool> serviceEnabledInSettings() async =>
      (await _ch.invokeMethod<bool>('isServiceEnabledInSettings')) ?? false;

  static Future<void> openAccessibilitySettings() =>
      _ch.invokeMethod('openAccessibilitySettings');

  /// Lets the person choose a PDF or picture. Returns its address, or null if they cancelled.
  static Future<String?> pickNotice() => _ch.invokeMethod<String>('pickNotice');

  /// Page images (JPEG paths) of a PDF, or the picture itself.
  static Future<List<String>> renderNotice(String uri) async =>
      ((await _ch.invokeMethod<List>('renderNotice', uri)) ?? [])
          .cast<String>();

  static Future<bool> bubbleEnabled() async =>
      (await _ch.invokeMethod<bool>('isBubbleEnabled')) ?? true;

  static Future<void> setBubbleEnabled(bool on) =>
      _ch.invokeMethod('setBubbleEnabled', on);
}
