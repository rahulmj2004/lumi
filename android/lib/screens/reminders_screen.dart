import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/i18n.dart';
import '../services/numbers.dart';
import '../services/reminders.dart';

/// Everything Lumi will remind you about.
class RemindersScreen extends StatefulWidget {
  const RemindersScreen({super.key});

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends State<RemindersScreen> {
  List<SavedReminder>? list;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final l = await ReminderStore.list();
    if (mounted) setState(() => list = l);
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: Text('⏰ ${tr('My reminders')}')),
      body: list == null
          ? const Center(child: CircularProgressIndicator())
          : list!.isEmpty
          ? const Padding(
              padding: EdgeInsets.all(28),
              child: Center(
                child: Text(
                  'No reminders yet.\n\nOpen a notice with Lumi and tap "Remind me" next to a deadline. '
                  'Or, in any text Lumi shows you, tap a date or press "Remind me".',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 17, height: 1.5),
                ),
              ),
            )
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text(
                  'Lumi reminds you at 9:00 the day before and on the last day. It vibrates and reads it aloud.',
                ),
                const SizedBox(height: 10),
                for (final r in list!)
                  Card(
                    elevation: 0,
                    color: cs.surfaceContainerHighest,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(r.what, style: readingStyleFor(context)),
                          const SizedBox(height: 4),
                          Text(
                            [
                              // the date itself, from iso; never deadline words the AI may have guessed
                              if (parseDate(r.iso) case final d?) ...[
                                '${weekday(d, settings.lang)} ${d.day}-${d.month}-${d.year}',
                                daysLeftText(d),
                              ] else
                                r.iso,
                              if (r.title.isNotEmpty) r.title,
                            ].join(' · '),
                            style: TextStyle(color: cs.onSurfaceVariant),
                          ),
                          Row(
                            children: [
                              TextButton.icon(
                                icon: const Icon(Icons.play_arrow_rounded),
                                label: const Text('Try it'),
                                onPressed: () {
                                  ReminderStore.test(r.id);
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'You will see and hear it in 3 seconds.',
                                      ),
                                    ),
                                  );
                                },
                              ),
                              TextButton.icon(
                                icon: const Icon(Icons.event_rounded),
                                label: Text(tr('Add to my calendar')),
                                onPressed: () => ReminderStore.addToCalendar(
                                  'Last day: ${r.what}',
                                  r.iso,
                                  note: r.title,
                                ),
                              ),
                              const Spacer(),
                              IconButton(
                                tooltip: 'Remove',
                                icon: const Icon(Icons.delete_outline_rounded),
                                onPressed: () async {
                                  await ReminderStore.remove(r.id);
                                  _load();
                                },
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}

TextStyle readingStyleFor(BuildContext context) => TextStyle(
  fontSize: settings.fontSize * .95,
  fontWeight: FontWeight.w700,
  height: 1.35,
);
