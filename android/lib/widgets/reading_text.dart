import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../app_state.dart';
import '../services/numbers.dart';
import '../services/settings.dart';

/// The text style built from the user's reading preferences.
TextStyle readingStyle(Settings s, {double scale = 1, FontWeight? weight}) {
  final base = TextStyle(
    fontSize: s.fontSize * scale,
    height: s.lineHeight,
    letterSpacing: s.letterSpacing,
    wordSpacing: s.wordSpacing,
    color: s.theme.ink,
    fontWeight: weight,
  );
  if (s.font == 'System') return base;
  try {
    return GoogleFonts.getFont(s.font, textStyle: base);
  } catch (_) {
    return base;
  }
}

/// Renders text with the user's typography and highlights the word being read aloud.
/// Money, percentages and dates get an orange dotted line: tap one to see it as a picture.
/// Phrases in [vague] get a blue line: tap to see what they plainly mean.
class ReadingText extends StatelessWidget {
  final String id;
  final String text;
  final double scale;
  final bool numbers;
  final List<({String phrase, String meaning})> vague;
  final void Function(Num date)? onRemind;
  const ReadingText({
    super.key,
    required this.id,
    required this.text,
    this.scale = 1,
    this.numbers = true,
    this.vague = const [],
    this.onRemind,
  });

  static final _word = RegExp(r'\S+');

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([settings, speaker]),
      builder: (context, _) {
        final style = readingStyle(settings, scale: scale);
        final active = speaker.isSpeaking(id);
        final nums = numbers ? findNumbers(text) : const <Num>[];
        final low = text.toLowerCase();
        final marks = <(int, int, String)>[]; // start, end, meaning
        for (final v in vague) {
          var i = low.indexOf(v.phrase.toLowerCase());
          while (i >= 0) {
            marks.add((i, i + v.phrase.length, v.meaning));
            i = low.indexOf(v.phrase.toLowerCase(), i + 1);
          }
        }
        final spans = <InlineSpan>[];
        var last = 0;
        for (final m in _word.allMatches(text)) {
          if (m.start > last)
            spans.add(TextSpan(text: text.substring(last, m.start)));
          final hit =
              active &&
              m.start < speaker.activeEnd &&
              m.end > speaker.activeStart;
          final n = nums
              .where((x) => m.start < x.end && m.end > x.start)
              .firstOrNull;
          final v = n == null
              ? marks.where((x) => m.start < x.$2 && m.end > x.$1).firstOrNull
              : null;
          var s = hit
              ? TextStyle(
                  backgroundColor: settings.theme.highlight,
                  fontWeight: FontWeight.w700,
                  color: settings.theme.name == 'Night'
                      ? Colors.white
                      : settings.theme.ink,
                )
              : const TextStyle();
          if (n != null || v != null) {
            s = s.copyWith(
              decoration: TextDecoration.underline,
              decorationStyle: TextDecorationStyle.dotted,
              decorationThickness: 2.5,
              decorationColor: n != null
                  ? const Color(0xFFF28C28)
                  : const Color(0xFF2F6FED),
            );
          }
          spans.add(
            TextSpan(
              text: m.group(0),
              style: s,
              recognizer: n != null
                  ? (TapGestureRecognizer()
                      ..onTap = () => showNumber(
                        context,
                        n,
                        settings.lang,
                        onRemind: onRemind == null ? null : () => onRemind!(n),
                      ))
                  : v != null
                  ? (TapGestureRecognizer()
                      ..onTap = () =>
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              duration: const Duration(seconds: 6),
                              content: Text(
                                v.$3,
                                style: const TextStyle(fontSize: 17),
                              ),
                            ),
                          ))
                  : null,
            ),
          );
          last = m.end;
        }
        if (last < text.length) spans.add(TextSpan(text: text.substring(last)));
        final rich = TextSpan(style: style, children: spans);
        // Tappable numbers need plain Text; otherwise keep the text selectable.
        return nums.isNotEmpty || marks.isNotEmpty
            ? Text.rich(rich)
            : SelectableText.rich(rich);
      },
    );
  }
}
