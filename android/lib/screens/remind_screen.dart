import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/ai.dart';
import '../services/i18n.dart';
import '../services/numbers.dart';
import '../services/reminders.dart';
import 'reminders_screen.dart';

/// "Remind me about this": Lumi finds what to do and when in any text; the person checks it, then saves.
class RemindScreen extends StatefulWidget {
  final String text;
  final String title;
  final List<ReminderDraft>?
  drafts; // already known (for example a date the person tapped)
  const RemindScreen({
    super.key,
    required this.text,
    this.title = '',
    this.drafts,
  });

  @override
  State<RemindScreen> createState() => _RemindScreenState();
}

class _RemindScreenState extends State<RemindScreen> {
  List<ReminderDraft> items = [];
  String note = '';
  String? error;
  bool loading = true, saved = false;

  @override
  void initState() {
    super.initState();
    if (widget.drafts != null) {
      items = widget.drafts!;
      loading = false;
    } else {
      _find();
    }
  }

  Future<void> _find() async {
    try {
      final (found, n) = await ai.makeReminder(widget.text);
      items = found;
      note = n;
    } catch (e) {
      error = '$e';
    }
    if (items.isEmpty) {
      final t = widget.text.trim();
      items = [
        ReminderDraft(t.length > 120 ? '${t.substring(0, 120)}…' : t, '', ''),
      ];
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> _pick(ReminderDraft d) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: DateTime(now.year + 3),
      initialDate: parseDate(d.iso) ?? now,
      helpText: 'The last day',
    );
    if (picked != null) setState(() => d.iso = isoOf(picked));
  }

  Future<void> _save() async {
    final today = isoOf(DateTime.now());
    final keep = items
        .where(
          (i) =>
              i.keep && i.what.trim().isNotEmpty && i.iso.compareTo(today) >= 0,
        )
        .toList();
    if (keep.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Choose a date that is today or later.')),
      );
      return;
    }
    await ReminderStore.add([
      for (final i in keep)
        {
          'what': i.what.trim(),
          'iso': i.iso,
          'by': i.by,
          'title': widget.title,
          'lang': settings.lang,
        },
    ]);
    if (mounted) setState(() => saved = true);
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: Text('⏰ ${tr('Remind me')}')),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : saved
          ? Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(
                    Icons.check_circle_rounded,
                    size: 72,
                    color: Color(0xFF3BB273),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    tr('Reminder set'),
                    style: const TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Lumi reminds you at 9:00 the day before and on the last day. It vibrates and reads it aloud.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 16),
                  ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(
                        builder: (_) => const RemindersScreen(),
                      ),
                    ),
                    child: Text(tr('My reminders')),
                  ),
                ],
              ),
            )
          : ListView(
              padding: const EdgeInsets.all(20),
              children: [
                if (error != null)
                  Card(
                    color: cs.errorContainer,
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Text(error!),
                    ),
                  ),
                const Text(
                  'Check what Lumi found. You can change the words or the date.',
                  style: TextStyle(fontSize: 16),
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: cs.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    widget.text,
                    maxLines: 5,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 14),
                  ),
                ),
                const SizedBox(height: 14),
                for (final d in items)
                  Card(
                    elevation: 0,
                    color: cs.primaryContainer.withValues(alpha: .4),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        children: [
                          Row(
                            children: [
                              Checkbox(
                                value: d.keep,
                                onChanged: (v) =>
                                    setState(() => d.keep = v ?? true),
                              ),
                              Expanded(
                                child: TextFormField(
                                  initialValue: d.what,
                                  style: const TextStyle(fontSize: 17),
                                  decoration: const InputDecoration(
                                    labelText: 'What to do',
                                    border: OutlineInputBorder(),
                                  ),
                                  onChanged: (v) => d.what = v,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              const SizedBox(width: 48),
                              OutlinedButton.icon(
                                icon: const Icon(Icons.event_rounded),
                                label: Text(
                                  d.iso.isEmpty ? 'Choose the last day' : d.iso,
                                ),
                                onPressed: () => _pick(d),
                              ),
                              const SizedBox(width: 10),
                              if (parseDate(d.iso) case final dt?)
                                Expanded(
                                  child: Text(
                                    '${weekday(dt, settings.lang)} · ${daysLeftText(dt)}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                if (note.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      note,
                      style: const TextStyle(fontStyle: FontStyle.italic),
                    ),
                  ),
              ],
            ),
      bottomNavigationBar: loading || saved
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(56),
                  ),
                  icon: const Icon(Icons.alarm_add_rounded),
                  label: Text(
                    tr('Remind me'),
                    style: const TextStyle(fontSize: 18),
                  ),
                  onPressed: _save,
                ),
              ),
            ),
    );
  }
}
