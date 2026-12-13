import 'dart:math';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Reading + AI preferences, persisted on device.
class ReadingTheme {
  final String name;
  final Color background;
  final Color ink;
  final Color highlight;
  const ReadingTheme(this.name, this.background, this.ink, this.highlight);
}

const readingThemes = <ReadingTheme>[
  ReadingTheme(
    'Cream',
    Color(0xFFFFF8E7),
    Color(0xFF2B2622),
    Color(0xFFFFD66B),
  ),
  ReadingTheme('Mint', Color(0xFFE9F7F1), Color(0xFF1E2B26), Color(0xFFA8E6CF)),
  ReadingTheme('Sky', Color(0xFFE8F1FB), Color(0xFF1C2433), Color(0xFFB9D8FF)),
  ReadingTheme(
    'Peach',
    Color(0xFFFDEDE4),
    Color(0xFF2E221D),
    Color(0xFFFFC4A3),
  ),
  ReadingTheme(
    'Night',
    Color(0xFF1E1C26),
    Color(0xFFEDE7D9),
    Color(0xFF6B5BD6),
  ),
];

const readingFonts = [
  'Lexend',
  'Atkinson Hyperlegible',
  'Comic Neue',
  'System',
];
const readingLevels = ['Very simple', 'Simple', 'Standard'];

/// Languages Lumi can write and read aloud in: code -> name in its own script.
const lumiLanguages = {
  'en': 'English',
  'ml': 'മലയാളം',
  'hi': 'हिन्दी',
  'ta': 'தமிழ்',
};

class Settings extends ChangeNotifier {
  late SharedPreferences _p;

  String font = 'Lexend';
  double fontSize = 21;
  double letterSpacing = 0.6;
  double wordSpacing = 3;
  double lineHeight = 1.8;
  int themeIndex = 0;
  String level = 'Simple';
  String lang = 'en';
  double speechRate = 1.0;

  /// The Lumi proxy (../lumi-proxy) holds the AI keys, so people need none.
  /// Built in with --dart-define=LUMI_SERVER=https://... (and LUMI_TOKEN if the proxy checks one).
  static const lumiServer = String.fromEnvironment('LUMI_SERVER');
  static const lumiToken = String.fromEnvironment('LUMI_TOKEN');
  bool get hasLumiServer => lumiServer.trim().isNotEmpty;
  String deviceId = '';

  String provider = lumiServer != ''
      ? 'Lumi'
      : 'Groq'; // Lumi | Groq | Grok | Claude | Gemini
  String grokKey = const String.fromEnvironment('XAI_API_KEY');
  String grokModel =
      ''; // empty = pick the newest Grok text model automatically
  String groqKey = const String.fromEnvironment('GROQ_API_KEY');
  String groqModel = 'openai/gpt-oss-120b';
  String claudeKey = const String.fromEnvironment('ANTHROPIC_API_KEY');
  String claudeModel = 'claude-opus-5-5';
  String geminiKey = const String.fromEnvironment('GEMINI_API_KEY');
  String geminiModel = 'gemini-2.5-flash';
  String elevenKey = const String.fromEnvironment('ELEVENLABS_API_KEY');
  String elevenVoice = '21m00Tcm4TlvDq8ikWAM';
  bool useEleven = true;

  ReadingTheme get theme =>
      readingThemes[themeIndex.clamp(0, readingThemes.length - 1)];
  bool get hasGemini => geminiKey.trim().isNotEmpty;
  bool get hasClaude => claudeKey.trim().isNotEmpty;
  bool get hasGroq => groqKey.trim().isNotEmpty;
  bool get hasGrok => grokKey.trim().isNotEmpty;
  bool get hasAi => switch (provider) {
    'Lumi' => hasLumiServer,
    'Gemini' => hasGemini,
    'Claude' => hasClaude,
    'Grok' => hasGrok,
    _ => hasGroq,
  };
  bool get elevenReady => useEleven && elevenKey.trim().isNotEmpty;

  Future<void> load() async {
    _p = await SharedPreferences.getInstance();
    font = _p.getString('font') ?? font;
    fontSize = _p.getDouble('fontSize') ?? fontSize;
    letterSpacing = _p.getDouble('letterSpacing') ?? letterSpacing;
    wordSpacing = _p.getDouble('wordSpacing') ?? wordSpacing;
    lineHeight = _p.getDouble('lineHeight') ?? lineHeight;
    themeIndex = _p.getInt('themeIndex') ?? themeIndex;
    level = _p.getString('level') ?? level;
    lang = _p.getString('lang') ?? lang;
    speechRate = _p.getDouble('speechRate') ?? speechRate;
    provider = _p.getString('aiProvider') ?? provider;
    final savedGroq = _p.getString('groqKey') ?? '';
    if (savedGroq.isNotEmpty) groqKey = savedGroq;
    groqModel = _p.getString('groqModel') ?? groqModel;
    grokKey = _p.getString('grokKey') ?? grokKey;
    grokModel = _p.getString('grokModel') ?? grokModel;
    claudeKey = _p.getString('claudeKey') ?? claudeKey;
    claudeModel = _p.getString('claudeModel') ?? claudeModel;
    geminiKey = _p.getString('geminiKey') ?? geminiKey;
    geminiModel = _p.getString('geminiModel') ?? geminiModel;
    elevenKey = _p.getString('elevenKey') ?? elevenKey;
    elevenVoice = _p.getString('elevenVoice') ?? elevenVoice;
    useEleven = _p.getBool('useEleven') ?? useEleven;
    if (provider == 'Lumi' && !hasLumiServer) provider = 'Groq';
    // Someone who never added a key of their own gets the free Lumi server.
    if (!hasAi && hasLumiServer) provider = 'Lumi';
    deviceId = _p.getString('deviceId') ?? '';
    if (deviceId.isEmpty) {
      final r = Random.secure();
      deviceId = List.generate(
        16,
        (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0'),
      ).join();
      await _p.setString('deviceId', deviceId);
    }
    notifyListeners();
  }

  void update(void Function(Settings s) change) {
    change(this);
    _p
      ..setString('font', font)
      ..setDouble('fontSize', fontSize)
      ..setDouble('letterSpacing', letterSpacing)
      ..setDouble('wordSpacing', wordSpacing)
      ..setDouble('lineHeight', lineHeight)
      ..setInt('themeIndex', themeIndex)
      ..setString('level', level)
      ..setString('lang', lang)
      ..setDouble('speechRate', speechRate)
      ..setString('aiProvider', provider)
      ..setString('groqKey', groqKey.trim())
      ..setString('groqModel', groqModel.trim())
      ..setString('grokKey', grokKey.trim())
      ..setString('grokModel', grokModel.trim())
      ..setString('claudeKey', claudeKey.trim())
      ..setString('claudeModel', claudeModel.trim())
      ..setString('geminiKey', geminiKey.trim())
      ..setString('geminiModel', geminiModel.trim())
      ..setString('elevenKey', elevenKey.trim())
      ..setString('elevenVoice', elevenVoice.trim())
      ..setBool('useEleven', useEleven);
    notifyListeners();
  }
}
