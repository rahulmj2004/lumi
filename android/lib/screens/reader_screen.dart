import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_state.dart';
import '../services/ai.dart';
import '../services/library.dart';
import '../services/native_bridge.dart';
import '../services/ocr.dart';
import '../widgets/reading_text.dart';
import '../services/i18n.dart';
import 'focus_screen.dart';
import 'pictures_screen.dart';
import 'remind_screen.dart';
import 'settings_screen.dart';

const sourceLabels = {
  'selection': 'Selected text',
  'screen': 'From screen',
  'menu': 'Text menu',
  'scan': 'Screen scan',
  'paste': 'Pasted',
  'camera': 'Camera',
  'gallery': 'Photo',
  'notice': 'Notice',
  'shared': 'Shared notice',
};

/// Shows a piece of text simplified, lets the user hear it with word highlighting,
/// ask questions about it and save it.
class ReaderScreen extends StatefulWidget {
  final LumiRequest? request;
  final Entry? entry;
  const ReaderScreen({super.key, this.request, this.entry});

  @override
  State<ReaderScreen> createState() => _ReaderScreenState();
}

class _ReaderScreenState extends State<ReaderScreen> {
  late final String id;
  late String source;
  DateTime createdAt = DateTime.now();
  String original = '';
  Simplified? result;
  final qa = <QA>[];
  String? step; // loading message
  String? error;
  bool showOriginal = false;
  bool asking = false;

  @override
  void initState() {
    super.initState();
    final e = widget.entry;
    if (e != null) {
      id = e.id;
      source = e.source;
      createdAt = e.createdAt;
      original = e.original;
      result = Simplified(e.title, e.simplified, e.keyTerms);
      qa.addAll(e.qa);
    } else {
      id = DateTime.now().microsecondsSinceEpoch.toString();
      source = widget.request?.source ?? 'paste';
      _start();
    }
  }

  @override
  void dispose() {
    speaker.stop();
    super.dispose();
  }

  Future<void> _start() async {
    final r = widget.request!;
    try {
      if (r.type == 'image' && r.imagePath != null) {
        setState(() => step = 'Reading the text in the picture…');
        original = await Ocr.readImage(r.imagePath!);
        if (original.trim().isEmpty) {
          setState(() {
            step = null;
            error = 'No text was found in this picture.';
          });
          return;
        }
      } else {
        original = (r.text ?? '').trim();
      }
      await _simplify();
    } catch (e) {
      setState(() {
        step = null;
        error = '$e';
      });
    }
  }

  Future<void> _simplify() async {
    setState(() {
      step = 'Making it easier to read…';
      error = null;
    });
    try {
      final s = await ai.simplify(original);
      if (!mounted) return;
      setState(() {
        result = s;
        step = null;
      });
      _autosave();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        step = null;
        error = '$e';
        showOriginal = true;
      });
    }
  }

  Entry _toEntry() => Entry(
    id: id,
    createdAt: createdAt,
    source: source,
    title: result?.title ?? 'Saved text',
    original: original,
    simplified: result?.text ?? '',
    keyTerms: result?.keyTerms ?? const [],
    qa: List.of(qa),
  );

  void _autosave() {
    if (library.contains(id)) library.save(_toEntry());
  }

  void _toggleSave() {
    if (library.contains(id)) {
      library.remove(id);
      _snack('Removed from library');
    } else {
      library.save(_toEntry());
      _snack('Saved to your library');
    }
    setState(() {});
  }

  void _snack(String m) => ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(m), duration: const Duration(seconds: 2)),
  );

  String get _mainText =>
      showOriginal || result == null ? original : result!.text;
  String get _mainId => '$id-${showOriginal || result == null ? 'o' : 's'}';

  Future<void> _ask([String? preset]) async {
    final ctrl = TextEditingController(text: preset);
    final q =
        preset ??
        await showModalBottomSheet<String>(
          context: context,
          isScrollControlled: true,
          showDragHandle: true,
          builder: (ctx) => Padding(
            padding: EdgeInsets.fromLTRB(
              20,
              0,
              20,
              MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Ask about this text',
                  style: Theme.of(ctx).textTheme.titleLarge,
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final s in const [
                      'What is this about?',
                      'What do I need to do?',
                      'Explain it like I am 10',
                      'Any dates or deadlines?',
                    ])
                      ActionChip(
                        label: Text(s),
                        onPressed: () => Navigator.pop(ctx, s),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: ctrl,
                  autofocus: true,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (v) => Navigator.pop(ctx, v),
                  decoration: InputDecoration(
                    hintText: 'Type your question…',
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.send_rounded),
                      onPressed: () => Navigator.pop(ctx, ctrl.text),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
    if (q == null || q.trim().isEmpty) return;
    setState(() => asking = true);
    try {
      final a = await ai.ask(original, q.trim());
      if (!mounted) return;
      setState(() => qa.add(QA(q.trim(), a.trim())));
      _autosave();
    } catch (e) {
      if (mounted) _snack('$e');
    } finally {
      if (mounted) setState(() => asking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([settings, speaker, library]),
      builder: (context, _) {
        final t = settings.theme;
        final saved = library.contains(id);
        return Scaffold(
          backgroundColor: t.background,
          appBar: AppBar(
            backgroundColor: t.background,
            foregroundColor: t.ink,
            title: Text(result?.title ?? 'Lumi'),
            actions: [
              IconButton(
                tooltip: 'Reading settings',
                icon: const Icon(Icons.text_fields_rounded),
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => const SettingsScreen(standalone: true),
                  ),
                ),
              ),
              IconButton(
                tooltip: saved ? 'Remove from library' : 'Save',
                icon: Icon(
                  saved ? Icons.bookmark_rounded : Icons.bookmark_add_outlined,
                ),
                onPressed: original.isEmpty ? null : _toggleSave,
              ),
            ],
          ),
          body: step != null ? _loading(t.ink) : _content(context),
          bottomNavigationBar: step != null || original.isEmpty
              ? null
              : _actions(context),
        );
      },
    );
  }

  Widget _loading(Color ink) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const CircularProgressIndicator(),
        const SizedBox(height: 20),
        Text(step!, style: readingStyle(settings, scale: 0.85)),
      ],
    ),
  );

  Widget _content(BuildContext context) {
    final t = settings.theme;
    final cs = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
      children: [
        Row(
          children: [
            Chip(
              avatar: const Icon(Icons.auto_awesome, size: 16),
              label: Text(sourceLabels[source] ?? source),
              visualDensity: VisualDensity.compact,
            ),
            const Spacer(),
            if (result != null)
              SegmentedButton<bool>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: false, label: Text('Simple')),
                  ButtonSegment(value: true, label: Text('Original')),
                ],
                selected: {showOriginal},
                onSelectionChanged: (v) {
                  speaker.stop();
                  setState(() => showOriginal = v.first);
                },
              ),
          ],
        ),
        if (error != null)
          Card(
            color: cs.errorContainer,
            margin: const EdgeInsets.symmetric(vertical: 12),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(error!, style: TextStyle(color: cs.onErrorContainer)),
                  if (original.isNotEmpty)
                    Wrap(
                      spacing: 8,
                      children: [
                        TextButton(
                          onPressed: _simplify,
                          child: const Text('Try again'),
                        ),
                        if (!settings.hasAi)
                          TextButton(
                            onPressed: () => Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) =>
                                    const SettingsScreen(standalone: true),
                              ),
                            ),
                            child: const Text('Open settings'),
                          ),
                      ],
                    ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 8),
        if (original.isNotEmpty) ReadingText(id: _mainId, text: _mainText),
        if (speaker.lastError != null && speaker.speakingId != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              speaker.lastError!,
              style: TextStyle(
                color: t.ink.withValues(alpha: 0.6),
                fontSize: 12,
              ),
            ),
          ),
        if (!showOriginal && (result?.keyTerms.isNotEmpty ?? false)) ...[
          const SizedBox(height: 24),
          Text(
            'Hard words',
            style: readingStyle(settings, scale: 0.8, weight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final k in result!.keyTerms)
                ActionChip(
                  label: Text(k.term),
                  avatar: const Icon(Icons.lightbulb_outline, size: 18),
                  onPressed: () => _showTerm(k),
                ),
            ],
          ),
        ],
        for (var i = 0; i < qa.length; i++) _qaCard(i),
        if (asking)
          const Padding(
            padding: EdgeInsets.all(20),
            child: Center(child: CircularProgressIndicator()),
          ),
      ],
    );
  }

  void _showTerm(KeyTerm k) => showDialog(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(k.term),
      content: Text(
        k.meaning,
        style: readingStyle(settings, scale: 0.9).copyWith(color: null),
      ),
      actions: [
        TextButton.icon(
          icon: const Icon(Icons.volume_up_rounded),
          label: const Text('Hear it'),
          onPressed: () => speaker.speak('$id-term', '${k.term}. ${k.meaning}'),
        ),
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('Close'),
        ),
      ],
    ),
  );

  Widget _qaCard(int i) {
    final item = qa[i];
    final t = settings.theme;
    return Container(
      margin: const EdgeInsets.only(top: 20),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: t.highlight.withValues(alpha: 0.25),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Q: ${item.question}',
                  style: readingStyle(
                    settings,
                    scale: 0.8,
                    weight: FontWeight.w700,
                  ),
                ),
              ),
              IconButton(
                icon: Icon(
                  speaker.isSpeaking('$id-qa-$i')
                      ? Icons.stop_circle_outlined
                      : Icons.volume_up_rounded,
                ),
                color: t.ink,
                onPressed: () => speaker.toggle('$id-qa-$i', item.answer),
              ),
            ],
          ),
          ReadingText(id: '$id-qa-$i', text: item.answer, scale: 0.9),
        ],
      ),
    );
  }

  Widget _actions(BuildContext context) {
    final speaking = speaker.isSpeaking(_mainId);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Other ways to take in the same text
            Row(
              children: [
                for (final (icon, label, go) in [
                  (
                    '🖼',
                    tr('Pictures'),
                    () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => PicturesScreen(text: original),
                      ),
                    ),
                  ),
                  (
                    '⏰',
                    tr('Remind me'),
                    () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => RemindScreen(
                          text: original,
                          title: result?.title ?? '',
                        ),
                      ),
                    ),
                  ),
                  (
                    '🎯',
                    tr('Focus'),
                    () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => FocusScreen(parts: _parts(_mainText)),
                      ),
                    ),
                  ),
                ])
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 3),
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size.fromHeight(46),
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                        ),
                        onPressed: () {
                          speaker.stop();
                          go();
                        },
                        child: Text(
                          '$icon $label',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 15),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  flex: 3,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(58),
                    ),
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
                            speaking
                                ? Icons.stop_rounded
                                : Icons.play_arrow_rounded,
                            size: 28,
                          ),
                    label: Text(
                      speaking ? 'Stop' : 'Read aloud',
                      style: const TextStyle(fontSize: 18),
                    ),
                    onPressed: () => speaker.toggle(_mainId, _mainText),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: FilledButton.tonalIcon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(58),
                    ),
                    icon: const Icon(Icons.question_answer_rounded),
                    label: const Text('Ask', style: TextStyle(fontSize: 18)),
                    onPressed: asking ? null : () => _ask(),
                  ),
                ),
                const SizedBox(width: 6),
                IconButton(
                  tooltip: 'Copy',
                  icon: const Icon(Icons.copy_rounded),
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: _mainText));
                    _snack('Copied');
                  },
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  /// Paragraphs for focus mode; long ones are split at sentence ends into bite-size parts.
  static List<String> _parts(String text) {
    final out = <String>[];
    for (final p in text.split(RegExp(r'\n\s*\n|\n(?=[-•*\d])'))) {
      final t = p.trim();
      if (t.isEmpty) continue;
      if (t.length < 320) {
        out.add(t);
        continue;
      }
      var cur = '';
      for (final sent in t.split(RegExp(r'(?<=[.!?।])\s+'))) {
        if (cur.isNotEmpty && cur.length + sent.length > 260) {
          out.add(cur.trim());
          cur = '';
        }
        cur += '$sent ';
      }
      if (cur.trim().isNotEmpty) out.add(cur.trim());
    }
    return out.isEmpty ? [text] : out;
  }
}
