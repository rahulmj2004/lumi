import 'package:flutter/material.dart';

import 'i18n.dart';

/// "Numbers made real": days left until a date, money as notes and coins, percentages as boxes.
class Num {
  final int start, end;
  final String kind; // money | pct | date
  final String raw;
  final num value;
  final DateTime? date;
  const Num(this.start, this.end, this.kind, this.raw, this.value, [this.date]);
}

const _months = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

DateTime? _mk(int y, int m, int d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  final dt = DateTime(y, m, d);
  return dt.year == y && dt.month == m && dt.day == d ? dt : null;
}

/// 18-12-2026, 18.12.2026, 18/12/2026, 18 Dec 2026, December 18, 2026, 2026-12-18 → DateTime.
DateTime? parseDate(String s) {
  s = s.trim();
  var m = RegExp(r'^(\d{4})-(\d{1,2})-(\d{1,2})$').firstMatch(s);
  if (m != null)
    return _mk(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
  m = RegExp(r'(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})').firstMatch(s);
  if (m != null) {
    var y = int.parse(m[3]!);
    if (y < 100) y += 2000;
    return _mk(y, int.parse(m[2]!), int.parse(m[1]!));
  }
  m = RegExp(
    r'(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})',
    caseSensitive: false,
  ).firstMatch(s);
  if (m != null && _months.contains(m[2]!.toLowerCase())) {
    return _mk(
      int.parse(m[3]!),
      _months.indexOf(m[2]!.toLowerCase()) + 1,
      int.parse(m[1]!),
    );
  }
  m = RegExp(
    r'([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})',
    caseSensitive: false,
  ).firstMatch(s);
  if (m != null && _months.contains(m[1]!.toLowerCase())) {
    return _mk(
      int.parse(m[3]!),
      _months.indexOf(m[1]!.toLowerCase()) + 1,
      int.parse(m[2]!),
    );
  }
  return null;
}

String isoOf(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Whole days from today; negative when the date has passed.
int daysUntil(DateTime d) {
  final now = DateTime.now();
  return DateTime(
    d.year,
    d.month,
    d.day,
  ).difference(DateTime(now.year, now.month, now.day)).inDays;
}

String daysLeftText(DateTime d) {
  final n = daysUntil(d);
  if (n == 0) return tr('Today');
  if (n == 1) return tr('Tomorrow');
  if (n > 1) return tr('{n} days left', {'n': '$n'});
  if (n == -1) return tr('Yesterday (passed)');
  return tr('{n} days ago (passed)', {'n': '${-n}'});
}

const _weekdays = {
  'en': [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ],
  'ml': ['തിങ്കൾ', 'ചൊവ്വ', 'ബുധൻ', 'വ്യാഴം', 'വെള്ളി', 'ശനി', 'ഞായർ'],
  'hi': [
    'सोमवार',
    'मंगलवार',
    'बुधवार',
    'गुरुवार',
    'शुक्रवार',
    'शनिवार',
    'रविवार',
  ],
  'ta': ['திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி', 'ஞாயிறு'],
};
String weekday(DateTime d, String lang) =>
    (_weekdays[lang] ?? _weekdays['en']!)[d.weekday - 1];

final _re = RegExp(
  r'(?<money>(?:Rs\.?|INR|₹)\s?(?<amt>\d[\d,]*)(?:\.\d{1,2})?(?:/-)?)'
  r'|(?<pct>(?<pv>\d{1,3}(?:\.\d+)?)\s?(?:%|percent(?:age)?\b))'
  r'|(?<date>\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4}\b)',
  caseSensitive: false,
);

/// The numbers worth explaining in a piece of text.
List<Num> findNumbers(String text) {
  final out = <Num>[];
  for (final m in _re.allMatches(text)) {
    if (m.namedGroup('money') != null) {
      final v = int.tryParse(m.namedGroup('amt')!.replaceAll(',', '')) ?? 0;
      if (v > 0) out.add(Num(m.start, m.end, 'money', m[0]!, v));
    } else if (m.namedGroup('pct') != null) {
      final v = double.tryParse(m.namedGroup('pv')!) ?? 0;
      if (v > 0 && v <= 100) out.add(Num(m.start, m.end, 'pct', m[0]!, v));
    } else if (m.namedGroup('date') != null) {
      final d = parseDate(m.namedGroup('date')!);
      if (d != null) out.add(Num(m.start, m.end, 'date', m[0]!, 0, d));
    }
  }
  return out;
}

const _ones = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const _tens = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
];
String numberWords(int n) {
  if (n < 20) return _ones[n];
  if (n < 100)
    return '${_tens[n ~/ 10]}${n % 10 > 0 ? ' ${_ones[n % 10]}' : ''}';
  if (n < 1000)
    return '${_ones[n ~/ 100]} hundred${n % 100 > 0 ? ' ${numberWords(n % 100)}' : ''}';
  if (n < 100000)
    return '${numberWords(n ~/ 1000)} thousand${n % 1000 > 0 ? ' ${numberWords(n % 1000)}' : ''}';
  if (n < 10000000)
    return '${numberWords(n ~/ 100000)} lakh${n % 100000 > 0 ? ' ${numberWords(n % 100000)}' : ''}';
  return '${numberWords(n ~/ 10000000)} crore${n % 10000000 > 0 ? ' ${numberWords(n % 10000000)}' : ''}';
}

(int, int)? _fraction(num p) {
  for (var d = 2; d <= 10; d++) {
    final n = p / 100 * d;
    if ((n - n.round()).abs() < 1e-9 && n.round() > 0) return (n.round(), d);
  }
  return null;
}

/// A bottom sheet that shows one number as a picture.
void showNumber(
  BuildContext context,
  Num n,
  String lang, {
  VoidCallback? onRemind,
}) {
  const blue = Color(0xFF2F6FED), orange = Color(0xFFF28C28);
  Widget big(String s) => Text(
    s,
    style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800),
  );
  Widget sub(String s) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Text(s, style: const TextStyle(fontSize: 18)),
  );
  final kids = <Widget>[];
  if (n.kind == 'money') {
    final v = n.value.toInt();
    kids.add(big('₹$v'));
    if (lang == 'en') kids.add(sub('${numberWords(v)} rupees'));
    if (v <= 20000) {
      const colors = {
        500: Color(0xFFCFD3C3),
        200: Color(0xFFF4C27A),
        100: Color(0xFFC9B7E6),
        50: Color(0xFF9FD8E0),
        20: Color(0xFFC6E09B),
        10: Color(0xFFD9B48F),
      };
      final chips = <Widget>[];
      var left = v;
      for (final d in [500, 200, 100, 50, 20, 10, 5, 2, 1]) {
        final c = left ~/ d;
        left -= c * d;
        for (var i = 0; i < c && i < 8; i++) {
          chips.add(
            d >= 10
                ? Container(
                    width: 64,
                    height: 32,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: colors[d],
                      borderRadius: BorderRadius.circular(5),
                      border: Border.all(color: Colors.black26),
                    ),
                    child: Text(
                      '₹$d',
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        color: Colors.black87,
                      ),
                    ),
                  )
                : Container(
                    width: 34,
                    height: 34,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: const Color(0xFFD9D4C7),
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.black26),
                    ),
                    child: Text(
                      '₹$d',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: Colors.black87,
                      ),
                    ),
                  ),
          );
        }
        if (c > 8)
          chips.add(
            Text('×$c', style: const TextStyle(fontWeight: FontWeight.w800)),
          );
      }
      kids.add(
        Padding(
          padding: const EdgeInsets.only(top: 14),
          child: Wrap(spacing: 6, runSpacing: 6, children: chips),
        ),
      );
    }
  } else if (n.kind == 'pct') {
    final fr = _fraction(n.value);
    final total = fr?.$2 ?? 10, on = fr?.$1 ?? (n.value / 10).round();
    kids.addAll([
      big('${n.value % 1 == 0 ? n.value.toInt() : n.value}%'),
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Wrap(
          spacing: 6,
          children: [
            for (var i = 0; i < total; i++)
              Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(
                  color: i < on ? blue : Colors.black12,
                  borderRadius: BorderRadius.circular(6),
                ),
              ),
          ],
        ),
      ),
      sub(
        fr != null
            ? tr('{a} out of every {b}', {'a': '${fr.$1}', 'b': '${fr.$2}'})
            : tr('about {a} out of every 10', {'a': '$on'}),
      ),
    ]);
  } else if (n.date != null) {
    final d = n.date!, left = daysUntil(d);
    kids.addAll([big(daysLeftText(d)), sub('${weekday(d, lang)}, ${n.raw}')]);
    if (left >= 0 && left <= 31) {
      kids.add(
        Padding(
          padding: const EdgeInsets.only(top: 12),
          child: Wrap(
            spacing: 4,
            runSpacing: 4,
            children: [
              for (var i = 0; i <= left; i++)
                Container(
                  width: 18,
                  height: 18,
                  decoration: BoxDecoration(
                    color: i == left
                        ? orange
                        : i == 0
                        ? blue
                        : Colors.black12,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
            ],
          ),
        ),
      );
    }
    if (left >= 0 && onRemind != null) {
      kids.add(
        Padding(
          padding: const EdgeInsets.only(top: 18),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
            ),
            icon: const Icon(Icons.alarm_add_rounded),
            label: Text(tr('Remind me'), style: const TextStyle(fontSize: 17)),
            onPressed: () {
              Navigator.pop(context);
              onRemind();
            },
          ),
        ),
      );
    }
  }
  showModalBottomSheet(
    context: context,
    showDragHandle: true,
    builder: (_) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: kids,
        ),
      ),
    ),
  );
}
