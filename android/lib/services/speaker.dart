import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:http/http.dart' as http;

import 'settings.dart';

/// Reads text aloud and reports which characters are being spoken, so the UI can
/// highlight word by word. Uses ElevenLabs (with character timestamps) when a key is set,
/// otherwise the phone's own offline voice.
class Speaker extends ChangeNotifier {
  final Settings settings;
  Speaker(this.settings) {
    _tts.setProgressHandler((text, start, end, word) {
      _setActive(_ttsOffset + start, _ttsOffset + end);
    });
    _tts.setCompletionHandler(_done);
    _tts.setCancelHandler(_done);
    _tts.setErrorHandler((_) => _done());
    _player.onPlayerComplete.listen((_) => _onPlayerComplete());
    _player.onPositionChanged.listen(_onPosition);
  }

  final _tts = FlutterTts();
  final _player = AudioPlayer();
  int _ttsOffset = 0;

  String? speakingId; // which piece of text is being read
  bool loading = false;
  int activeStart = -1;
  int activeEnd = -1;
  String? lastError;
  String? voiceUsed;

  List<double> _charStarts = const [];
  String _text = '';

  bool isSpeaking(String id) => speakingId == id;

  void _setActive(int s, int e) {
    if (s == activeStart && e == activeEnd) return;
    activeStart = s;
    activeEnd = e;
    notifyListeners();
  }

  void _done() {
    speakingId = null;
    loading = false;
    activeStart = activeEnd = -1;
    notifyListeners();
  }

  Future<void> stop() async {
    _chunks = const [];
    await _tts.stop();
    await _player.stop();
    _done();
  }

  Future<void> toggle(String id, String text) async {
    if (speakingId == id) return stop();
    await speak(id, text);
  }

  Future<void> speak(String id, String text) async {
    await stop();
    _text = text;
    speakingId = id;
    lastError = null;
    notifyListeners();
    if (settings.elevenReady && scriptLang(text) == 'en-US') {
      try {
        await _speakEleven(text);
        voiceUsed = 'ElevenLabs';
        return;
      } catch (e) {
        lastError = 'ElevenLabs unavailable, using phone voice. ($e)';
      }
    }
    voiceUsed = 'Phone voice';
    await _speakTts(text);
  }

  /// The language a text is written in, from its script (the reader may mix English and Malayalam).
  static String scriptLang(String t) {
    if (RegExp(r'[\u0D00-\u0D7F]').hasMatch(t)) return 'ml-IN';
    if (RegExp(r'[\u0900-\u097F]').hasMatch(t)) return 'hi-IN';
    if (RegExp(r'[\u0B80-\u0BFF]').hasMatch(t)) return 'ta-IN';
    return 'en-US';
  }

  Future<void> _speakTts(String text) async {
    _ttsOffset = 0;
    final lang = scriptLang(text);
    if (lang != 'en-US' && await _tts.isLanguageAvailable(lang) != true) {
      if (settings.hasLumiServer) {
        try {
          voiceUsed = 'Lumi voice';
          return await _speakLumi(text, lang);
        } catch (e) {
          loading = false;
          lastError = 'Could not get the voice from Lumi. ($e)';
          notifyListeners();
          return _done();
        }
      }
      lastError =
          'Your phone has no ${lumiLanguages[lang.substring(0, 2)]} voice yet. '
          'Open Settings → Text-to-speech → Google speech services and download it.';
      notifyListeners();
    }
    await _tts.setLanguage(lang);
    await _tts.setSpeechRate((0.5 * settings.speechRate).clamp(0.2, 1.0));
    await _tts.setPitch(1.0);
    await _tts.speak(text);
  }

  Future<void> _speakEleven(String text) async {
    loading = true;
    notifyListeners();
    final res = await http
        .post(
          Uri.parse(
            'https://api.elevenlabs.io/v1/text-to-speech/${settings.elevenVoice}/with-timestamps',
          ),
          headers: {
            'xi-api-key': settings.elevenKey,
            'Content-Type': 'application/json',
          },
          body: jsonEncode({
            'text': text,
            'model_id': 'eleven_flash_v2_5',
            'voice_settings': {
              'stability': 0.6,
              'similarity_boost': 0.75,
              'speed': settings.speechRate.clamp(0.7, 1.2),
            },
          }),
        )
        .timeout(const Duration(seconds: 60));
    if (res.statusCode != 200) throw 'HTTP ${res.statusCode}';
    final j = jsonDecode(res.body);
    final audio = base64Decode(j['audio_base64'] as String);
    final align = j['alignment'] ?? j['normalized_alignment'];
    _charStarts = ((align?['character_start_times_seconds'] as List?) ?? [])
        .map((e) => (e as num).toDouble())
        .toList();
    loading = false;
    if (speakingId == null) return; // stopped while loading
    notifyListeners();
    await _player.play(BytesSource(audio, mimeType: 'audio/mpeg'));
  }

  // ---------- Lumi server voice (for languages the phone has no voice for) ----------
  List<(int, int)> _chunks =
      const []; // character ranges of _text, played one after another
  int _chunk = 0;
  final _voiceCache = <String, Future<Uint8List>>{};

  /// Splits text into pieces of at most ~900 characters, at paragraph or sentence ends.
  static List<(int, int)> _split(String t) {
    final out = <(int, int)>[];
    var start = 0;
    while (start < t.length) {
      var end = (start + 900).clamp(0, t.length);
      if (end < t.length) {
        final cut = [
          t.lastIndexOf('\n', end),
          t.lastIndexOf('. ', end),
          t.lastIndexOf('। ', end),
        ].reduce((a, b) => a > b ? a : b);
        if (cut > start + 200) end = cut + 1;
      }
      if (t.substring(start, end).trim().isNotEmpty) out.add((start, end));
      start = end;
    }
    return out;
  }

  Future<Uint8List> _fetchVoice(String text, String lang) {
    final key = '$lang|$text';
    final f = _voiceCache.putIfAbsent(key, () => _downloadVoice(text, lang));
    f
        .then(
          (_) {},
          onError: (Object _) {
            _voiceCache.remove(key);
          },
        )
        .ignore();
    return f;
  }

  Future<Uint8List> _downloadVoice(String text, String lang) async {
    final res = await http
        .post(
          Uri.parse(
            '${Settings.lumiServer.replaceAll(RegExp(r'/+$'), '')}/speak',
          ),
          headers: {
            'Content-Type': 'application/json',
            'X-Lumi-Device': settings.deviceId,
            if (Settings.lumiToken.isNotEmpty)
              'X-Lumi-Token': Settings.lumiToken,
          },
          body: jsonEncode({'text': text, 'lang': lang.substring(0, 2)}),
        )
        .timeout(const Duration(seconds: 60));
    final j = jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode != 200)
      throw '${j['error'] ?? 'HTTP ${res.statusCode}'}';
    return base64Decode(j['audio'] as String);
  }

  Future<void> _speakLumi(String text, String lang) async {
    _chunks = _split(text);
    _chunk = 0;
    _charStarts = const [];
    await _playChunk(lang);
  }

  Future<void> _playChunk(String lang) async {
    if (speakingId == null || _chunk >= _chunks.length) return _done();
    final (s, e) = _chunks[_chunk];
    loading = true;
    notifyListeners();
    final bytes = await _fetchVoice(_text.substring(s, e), lang);
    if (_chunk + 1 < _chunks.length) {
      final (s2, e2) = _chunks[_chunk + 1];
      _fetchVoice(
        _text.substring(s2, e2),
        lang,
      ).ignore(); // get the next part ready
    }
    loading = false;
    if (speakingId == null) return;
    _setActive(s, e); // highlight the part being read
    await _player.setPlaybackRate(settings.speechRate.clamp(0.6, 1.4));
    await _player.play(BytesSource(bytes, mimeType: 'audio/mpeg'));
  }

  void _onPlayerComplete() {
    if (_chunks.isNotEmpty &&
        _chunk + 1 < _chunks.length &&
        speakingId != null) {
      _chunk++;
      _playChunk(scriptLang(_text));
    } else {
      _chunks = const [];
      _done();
    }
  }

  void _onPosition(Duration pos) {
    if (_charStarts.isEmpty || speakingId == null) return;
    final t = pos.inMilliseconds / 1000.0;
    // Binary search: last char whose start time <= t.
    var lo = 0, hi = _charStarts.length - 1, idx = 0;
    while (lo <= hi) {
      final mid = (lo + hi) >> 1;
      if (_charStarts[mid] <= t) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx >= _text.length) return;
    // Expand to the whole word.
    var s = idx, e = idx;
    while (s > 0 && !_isSpace(_text.codeUnitAt(s - 1))) {
      s--;
    }
    while (e < _text.length && !_isSpace(_text.codeUnitAt(e))) {
      e++;
    }
    _setActive(s, e);
  }

  static bool _isSpace(int c) => c == 32 || c == 10 || c == 9 || c == 13;

  @override
  void dispose() {
    _tts.stop();
    _player.dispose();
    super.dispose();
  }
}
