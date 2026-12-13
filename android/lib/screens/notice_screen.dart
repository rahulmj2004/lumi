import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/ai.dart';
import '../services/i18n.dart';
import '../services/library.dart';
import '../services/native_bridge.dart';
import '../services/numbers.dart';
import '../services/reminders.dart';
import '../services/ocr.dart';
import '../services/settings.dart';
import '../widgets/reading_text.dart';
import 'remind_screen.dart';

/// A notice (PDF or photo) explained: what it is, who it is for, what to do by when,
/// the dates, an easy version to read or hear, hard words, and questions.
class NoticeScreen extends StatefulWidget {
  final String uri;
  final String source;
  const NoticeScreen({super.key, required this.uri, this.source = 'notice'});

  @override
  State<NoticeScreen> createState() => _NoticeScreenState();
}

class _NoticeScreenState extends State<NoticeScreen> {
  final id = 'notice-${DateTime.now().microsecondsSinceEpoch}';
  String text = '';
  Notice? notice;
  String? step;
  String? error;
  bool showOriginal = false;
  bool more = false;
  bool saved = false;
  bool asking = false;
  final qa = <QA>[];
  final askCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _open();
  }

  @override
  void dispose() {
    speaker.stop();
    askCtrl.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    setState(() => step = tr('Opening the notice…'));
    try {
      final pages = await NativeBridge.renderNotice(widget.uri);
      final parts = <String>[];
      for (var i = 0; i < pages.length; i++) {
        if (!mounted) return;
        if (pages.length > 1) {
          setState(
            () => step = tr('Reading page {n} of {t}…', {
              'n': '${i + 1}',
              't': '${pages.length}',
            }),
          );
        }
        parts.add(await Ocr.readImage(pages[i]));
      }
      text = parts.where((p) => p.trim().isNotEmpty).join('\n\n');
      if (text.trim().length < 20) {
        throw 'Lumi could not find text in this file. Try a clearer photo.';
      }
      await _explain();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        step = null;
        final msg = '$e'.replaceFirst(
          RegExp(r'^PlatformException\([^,]*, '),
          '',
        );
        // Never show a stack trace or Java error to the reader
        error = RegExp(r'Exception|\bat [\w.$<>]+\(|null object').hasMatch(msg)
            ? 'Lumi could not read this file. Try again, or take a clear photo of the notice.'
            : msg;
      });
    }
  }

  Future<void> _explain() async {
    speaker.stop();
    setState(() {
      step = tr('Making it easy to read…');
      error = null;
    });
    try {
      final n = await ai.notice(text);
      if (!mounted) return;
      setState(() {
        notice = n;
        step = null;
      });
      if (saved) _save();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        step = null;
        error = '$e';
        showOriginal = true;
      });
    }
  }

  static const _stepIcons = {
    'register': '📝',
    'pay': '💰',
    'date': '📅',
    'document': '📄',
    'exam': '✍️',
    'upload': '📤',
    'sign': '✒️',
    'visit': '🏫',
    'call': '📞',
    'read': '📖',
    'submit': '📮',
    'attend': '🙋',
    'check': '✅',
    'print': '🖨️',
    'email': '📧',
    'photo': '📷',
    'collect': '📥',
    'info': 'ℹ️',
  };

  bool _upcoming(String iso) {
    final d = parseDate(iso);
    return d != null && daysUntil(d) >= 0;
  }

  void _remindSteps(Notice n, List<NoticeStep> steps) => Navigator.push(
    context,
    MaterialPageRoute(
      builder: (_) => RemindScreen(
        text: n.what.isEmpty ? n.title : n.what,
        title: n.title,
        drafts: [for (final s in steps) ReminderDraft(s.what, s.byIso, s.by)],
      ),
    ),
  );

  /// The calm answer first: do I need to do anything, and how long do I have?
  Widget _calmCard(Notice n) {
    final next = [
      for (final s in n.todo)
        if (_upcoming(s.byIso)) parseDate(s.byIso)!,
    ]..sort();
    const ink = Color(0xFF2B2622);
    final say = n.calm.isNotEmpty
        ? n.calm
        : n.actionNeeded
        ? tr('Yes, you need to do something.')
        : tr('No. This is only for your information.');
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: n.actionNeeded
            ? const Color(0xFFFFE7CC)
            : const Color(0xFFDDF5E6),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        children: [
          Text(
            n.actionNeeded ? '📌' : '😌',
            style: const TextStyle(fontSize: 42),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  say,
                  style: readingStyle(
                    settings,
                    weight: FontWeight.w800,
                  ).copyWith(color: ink),
                ),
                if (next.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      '⏳ ${daysLeftText(next.first)}',
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFFB85C00),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          IconButton(
            tooltip: tr('Listen'),
            icon: Icon(
              speaker.isSpeaking('$id-calm')
                  ? Icons.stop_rounded
                  : Icons.volume_up_rounded,
              color: ink,
            ),
            onPressed: () => speaker.toggle('$id-calm', say),
          ),
        ],
      ),
    );
  }

  /// One step as a picture card: big icon, a few words, the full sentence, the deadline and its buttons.
  Widget _stepCard(int i, NoticeStep s, Color card, Notice n) {
    final d = parseDate(s.byIso);
    final say = s.by.isEmpty
        ? s.what
        : '${s.what}. ${tr('By {d}', {'d': s.by})}';
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(14, 14, 8, 6),
      decoration: BoxDecoration(
        color: card,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(_stepIcons[s.icon] ?? '✅', style: const TextStyle(fontSize: 44)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${i + 1}. ${s.short}',
                  style: readingStyle(
                    settings,
                    scale: 1.05,
                    weight: FontWeight.w800,
                  ),
                ),
                if (s.short != s.what)
                  Text(s.what, style: readingStyle(settings, scale: .85)),
                if (s.by.isNotEmpty)
                  Container(
                    margin: const EdgeInsets.only(top: 8),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFD66B),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      tr('By {d}', {'d': s.by}) +
                          (d != null ? ' · ${daysLeftText(d)}' : ''),
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF2B2622),
                        fontSize: 15,
                      ),
                    ),
                  ),
                Wrap(
                  children: [
                    IconButton(
                      tooltip: tr('Listen'),
                      icon: Icon(
                        speaker.isSpeaking('$id-step$i')
                            ? Icons.stop_rounded
                            : Icons.volume_up_rounded,
                      ),
                      onPressed: () => speaker.toggle('$id-step$i', say),
                    ),
                    if (_upcoming(s.byIso)) ...[
                      TextButton.icon(
                        icon: const Icon(Icons.alarm_add_rounded),
                        label: Text(tr('Remind me')),
                        onPressed: () => _remindSteps(n, [s]),
                      ),
                      IconButton(
                        tooltip: tr('Add to my calendar'),
                        icon: const Icon(Icons.event_rounded),
                        onPressed: () => ReminderStore.addToCalendar(
                          'Last day: ${s.what}',
                          s.byIso,
                          note: n.title,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  String get _listenText {
    final n = notice!;
    return [
      n.what,
      for (final t in n.todo)
        t.by.isEmpty ? t.what : '${t.what}. ${tr('By {d}', {'d': t.by})}',
      n.simplified,
    ].where((s) => s.trim().isNotEmpty).join('\n\n');
  }

  void _save() {
    final n = notice;
    if (n == null) return;
    library.save(
      Entry(
        id: id,
        createdAt: DateTime.now(),
        source: widget.source,
        title: n.title,
        original: text,
        simplified: _listenText,
        keyTerms: n.keyTerms,
        qa: List.of(qa),
      ),
    );
    setState(() => saved = true);
  }

  Future<void> _ask() async {
    final q = askCtrl.text.trim();
    if (q.isEmpty || asking) return;
    setState(() => asking = true);
    try {
      final a = await ai.ask(text, q);
      if (!mounted) return;
      setState(() {
        qa.insert(0, QA(q, a));
        askCtrl.clear();
      });
      if (saved) _save();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('$e')));
    } finally {
      if (mounted) setState(() => asking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([settings, speaker]),
      builder: (context, _) {
        final t = settings.theme;
        return Scaffold(
          backgroundColor: t.background,
          appBar: AppBar(
            backgroundColor: t.background,
            foregroundColor: t.ink,
            title: const Text(
              'Notice',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
            actions: [
              if (notice != null)
                IconButton(
                  tooltip: saved ? tr('Saved') : tr('Save'),
                  icon: Icon(
                    saved
                        ? Icons.bookmark_rounded
                        : Icons.bookmark_border_rounded,
                  ),
                  onPressed: saved ? null : _save,
                ),
            ],
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(52),
              child: SizedBox(
                height: 52,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 6,
                  ),
                  children: [
                    for (final e in lumiLanguages.entries)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(e.value),
                          selected: settings.lang == e.key,
                          onSelected: step != null
                              ? null
                              : (_) {
                                  settings.update((s) => s.lang = e.key);
                                  if (text.isNotEmpty) _explain();
                                },
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
          body: step != null
              ? _loading(t)
              : error != null && notice == null && !showOriginal
              ? _error(t)
              : _body(context, t),
          bottomNavigationBar: notice == null || showOriginal
              ? null
              : _actions(),
        );
      },
    );
  }

  Widget _loading(ReadingTheme t) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const CircularProgressIndicator(),
        const SizedBox(height: 18),
        Text(
          step!,
          style: readingStyle(settings, scale: .9),
          textAlign: TextAlign.center,
        ),
      ],
    ),
  );

  Widget _error(ReadingTheme t) => Padding(
    padding: const EdgeInsets.all(24),
    child: Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Icon(Icons.error_outline_rounded, size: 48, color: t.ink),
        const SizedBox(height: 12),
        Text(
          error!,
          style: readingStyle(settings, scale: .9),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: text.isEmpty ? _open : _explain,
          child: const Text('Try again'),
        ),
      ],
    ),
  );

  Widget _body(BuildContext context, ReadingTheme t) {
    final n = notice;
    final cs = Theme.of(context).colorScheme;
    final card = t.ink.withValues(alpha: .06);
    Widget h(String s) => Padding(
      padding: const EdgeInsets.only(top: 22, bottom: 8),
      child: Text(
        s,
        style: readingStyle(settings, scale: .95, weight: FontWeight.w700),
      ),
    );
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
      children: [
        if (error != null)
          Card(
            color: cs.errorContainer,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Text(error!),
            ),
          ),
        if (n != null)
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              icon: Icon(
                showOriginal ? Icons.auto_awesome : Icons.description_outlined,
              ),
              label: Text(showOriginal ? tr('Easy version') : tr('Original')),
              onPressed: () {
                speaker.stop();
                setState(() => showOriginal = !showOriginal);
              },
            ),
          ),
        if (showOriginal || n == null)
          ReadingText(id: '$id-orig', text: text, scale: .9)
        else ...[
          Text(
            n.title,
            style: readingStyle(settings, scale: 1.35, weight: FontWeight.w800),
          ),
          const SizedBox(height: 14),
          _calmCard(n),
          if (n.todo.isNotEmpty) ...[
            h(tr('Steps')),
            for (var i = 0; i < n.todo.length; i++)
              _stepCard(i, n.todo[i], card, n),
            if (n.todo.where((s) => _upcoming(s.byIso)).length > 1)
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(52),
                ),
                icon: const Icon(Icons.alarm_add_rounded),
                label: Text(
                  tr('Remind me of everything'),
                  style: const TextStyle(fontSize: 17),
                ),
                onPressed: () => _remindSteps(
                  n,
                  n.todo.where((s) => _upcoming(s.byIso)).toList(),
                ),
              ),
          ],
          const SizedBox(height: 14),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(50),
            ),
            onPressed: () => setState(() => more = !more),
            icon: Icon(
              more ? Icons.expand_less_rounded : Icons.expand_more_rounded,
            ),
            label: Text(
              more ? tr('Show less') : tr('Tell me more'),
              style: const TextStyle(fontSize: 17),
            ),
          ),
          if (more) ...[
            const SizedBox(height: 12),
            if (n.what.isNotEmpty) _infoCard(tr('What is it?'), n.what, card),
            if (n.who.isNotEmpty) _infoCard(tr('Who is it for?'), n.who, card),
            if (n.dates.isNotEmpty) ...[
              h(tr('Dates in this notice')),
              for (final d in n.dates)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 128,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              d.date,
                              style: readingStyle(
                                settings,
                                scale: .85,
                                weight: FontWeight.w800,
                              ),
                            ),
                            if (parseDate(d.iso.isEmpty ? d.date : d.iso)
                                case final dt?)
                              Text(
                                daysLeftText(dt),
                                style: const TextStyle(
                                  color: Color(0xFFF28C28),
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: Text(
                          d.what,
                          style: readingStyle(settings, scale: .85),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
            if (n.simplified.isNotEmpty) ...[
              h(tr('The notice, made easy')),
              ReadingText(
                id: id,
                text: _listenText,
                vague: n.vague,
                onRemind: (hit) => Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => RemindScreen(
                      text: n.simplified,
                      title: n.title,
                      drafts: [
                        ReminderDraft(n.title, isoOf(hit.date!), hit.raw),
                      ],
                    ),
                  ),
                ),
              ),
            ],
            if (n.vague.isNotEmpty) ...[
              h(tr('Say it straight')),
              for (final v in n.vague)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text.rich(
                    TextSpan(
                      style: readingStyle(settings, scale: .9),
                      children: [
                        TextSpan(
                          text: '“${v.phrase}” ',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        const TextSpan(text: '→ '),
                        TextSpan(text: v.meaning),
                      ],
                    ),
                  ),
                ),
            ],
            if (n.keyTerms.isNotEmpty) ...[
              h(tr('Hard words')),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final k in n.keyTerms)
                    ActionChip(
                      label: Text(k.term, style: const TextStyle(fontSize: 16)),
                      onPressed: () => showDialog(
                        context: context,
                        builder: (_) => AlertDialog(
                          title: Text(k.term),
                          content: Text(
                            k.meaning,
                            style: readingStyle(settings),
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => speaker.toggle(
                                '$id-term',
                                '${k.term}. ${k.meaning}',
                              ),
                              child: Text(tr('Listen')),
                            ),
                            TextButton(
                              onPressed: () => Navigator.pop(context),
                              child: const Text('OK'),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ],
          h(tr('Ask a question')),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: askCtrl,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (_) => _ask(),
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: asking ? null : _ask,
                child: asking
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(tr('Ask')),
              ),
            ],
          ),
          for (var i = 0; i < qa.length; i++)
            Container(
              margin: const EdgeInsets.only(top: 12),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: card,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    qa[i].question,
                    style: readingStyle(
                      settings,
                      scale: .8,
                      weight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ReadingText(id: '$id-qa-$i', text: qa[i].answer, scale: .9),
                  Align(
                    alignment: Alignment.centerRight,
                    child: IconButton(
                      icon: Icon(
                        speaker.isSpeaking('$id-qa-$i')
                            ? Icons.stop_rounded
                            : Icons.volume_up_rounded,
                      ),
                      onPressed: () =>
                          speaker.toggle('$id-qa-$i', qa[i].answer),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ],
    );
  }

  Widget _infoCard(String label, String body, Color bg) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: bg,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: readingStyle(settings, scale: .7, weight: FontWeight.w600),
        ),
        const SizedBox(height: 4),
        Text(body, style: readingStyle(settings)),
      ],
    ),
  );

  Widget _actions() {
    final speaking = speaker.isSpeaking(id);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: FilledButton.icon(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(58)),
          icon: speaking && speaker.loading
              ? const SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : Icon(
                  speaking ? Icons.stop_rounded : Icons.play_arrow_rounded,
                  size: 28,
                ),
          label: Text(
            speaking
                ? (speaker.loading
                      ? tr('Getting the voice ready…')
                      : tr('Stop'))
                : tr('Listen'),
            style: const TextStyle(fontSize: 18),
          ),
          onPressed: () => speaker.toggle(id, _listenText),
        ),
      ),
    );
  }
}
