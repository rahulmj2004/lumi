import 'package:flutter_test/flutter_test.dart';
import 'package:lumi/services/ai.dart';
import 'package:lumi/services/numbers.dart';

void main() {
  test('dates in Indian notice formats are understood', () {
    expect(parseDate('18-12-2026'), DateTime(2026, 12, 18));
    expect(parseDate('18.12.2026'), DateTime(2026, 12, 18));
    expect(parseDate('18th December, 2026'), DateTime(2026, 12, 18));
    expect(parseDate('Dec 18, 2026'), DateTime(2026, 12, 18));
    expect(parseDate('2026-12-18'), DateTime(2026, 12, 18));
    expect(parseDate('31-02-2026'), isNull);
  });

  test('money, percentages and dates are found in text', () {
    final n = findNumbers('Pay Rs. 1,250/- by 20-12-2026. You need 75% attendance.');
    expect(n.map((x) => x.kind), ['money', 'date', 'pct']);
    expect(n[0].value, 1250);
    expect(n[2].value, 75);
    expect(numberWords(1250), 'one thousand two hundred fifty');
    expect(numberWords(150000), 'one lakh fifty thousand');
  });

  test('days left counts from today', () {
    final now = DateTime.now();
    expect(daysUntil(DateTime(now.year, now.month, now.day + 5)), 5);
    expect(isoOf(DateTime(2026, 1, 9)), '2026-01-09');
  });

  test('notice JSON keeps calm answer, picture steps and vague phrases', () {
    final n = Notice.fromJson({
      'title': 'Exam fee',
      'actionNeeded': true,
      'calm': 'Yes. Pay the fee.',
      'todo': [
        {'do': 'Pay the exam fee at the college office', 'short': 'Pay fee', 'icon': 'pay', 'by': '20-12-2026', 'byIso': '2026-12-20'},
        {'do': ''},
      ],
      'dates': [{'date': '20-12-2026', 'iso': 'bad', 'what': 'Last day'}],
      'vague': [{'phrase': 'in due course', 'meaning': 'later; no date given'}],
    });
    expect(n.calm, 'Yes. Pay the fee.');
    expect(n.todo.single.short, 'Pay fee');
    expect(n.todo.single.byIso, '2026-12-20');
    expect(n.dates.single.iso, '');
    expect(n.vague.single.phrase, 'in due course');
  });

  test('picture story JSON', () {
    final p = PictureStory.fromJson({
      'title': 'Revaluation',
      'kind': 'steps',
      'cards': [
        {'emoji': '📅', 'label': 'Check result date', 'detail': 'Find it.'},
        {'emoji': '', 'label': 'Pay', 'detail': 'Rs. 500'},
        {'label': ''},
      ],
    });
    expect(p.steps, isTrue);
    expect(p.cards.length, 2);
    expect(p.cards[1].emoji, '•');
  });
}
