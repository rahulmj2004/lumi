import 'package:flutter/services.dart';

/// Deadline reminders, kept and fired by Android (see Reminders.kt): 9:00 the day before and on the day.
class SavedReminder {
  final String id, what, iso, by, title, lang;
  SavedReminder(Map m)
    : id = '${m['id']}',
      what = '${m['what']}',
      iso = '${m['iso']}',
      by = '${m['by'] ?? ''}',
      title = '${m['title'] ?? ''}',
      lang = '${m['lang'] ?? 'en'}';
}

class ReminderStore {
  static const _ch = MethodChannel('lumi/native');

  /// items: [{what, iso (YYYY-MM-DD), by, title, lang}]. Returns how many are set.
  static Future<int> add(List<Map<String, String>> items) async =>
      (await _ch.invokeMethod<int>('remindersAdd', items)) ?? 0;

  static Future<List<SavedReminder>> list() async => [
    for (final m in (await _ch.invokeMethod<List>('remindersList')) ?? const [])
      SavedReminder(m as Map),
  ];

  static Future<void> remove(String id) =>
      _ch.invokeMethod('remindersRemove', id);

  static Future<void> test(String id) => _ch.invokeMethod('remindersTest', id);

  static Future<bool> addToCalendar(
    String title,
    String iso, {
    String note = 'From Lumi',
  }) async =>
      (await _ch.invokeMethod<bool>('addToCalendar', {
        'title': title,
        'iso': iso,
        'note': note,
      })) ??
      false;
}
