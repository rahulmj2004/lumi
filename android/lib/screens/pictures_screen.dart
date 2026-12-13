import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/ai.dart';
import '../services/i18n.dart';
import '../services/settings.dart';
import '../widgets/reading_text.dart';
import 'remind_screen.dart';

/// Hard text as a short picture story: a few cards, each one big icon, a few words and one sentence.
class PicturesScreen extends StatefulWidget {
  final String text;
  const PicturesScreen({super.key, required this.text});

  @override
  State<PicturesScreen> createState() => _PicturesScreenState();
}

class _PicturesScreenState extends State<PicturesScreen> {
  final id = 'pics-${DateTime.now().microsecondsSinceEpoch}';
  PictureStory? story;
  String? error;

  @override
  void initState() {
    super.initState();
    _make();
  }

  @override
  void dispose() {
    speaker.stop();
    super.dispose();
  }

  Future<void> _make() async {
    setState(() {
      story = null;
      error = null;
    });
    try {
      final s = await ai.pictures(widget.text);
      if (mounted) setState(() => story = s);
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    }
  }

  String _say(int i) => '${story!.cards[i].label}. ${story!.cards[i].detail}';

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([settings, speaker]),
      builder: (context, _) {
        final t = settings.theme;
        final s = story;
        return Scaffold(
          backgroundColor: t.background,
          appBar: AppBar(
            backgroundColor: t.background,
            foregroundColor: t.ink,
            title: Text(tr('Pictures')),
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
                          onSelected: (_) {
                            settings.update((x) => x.lang = e.key);
                            _make();
                          },
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
          body: error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _make,
                          child: const Text('Try again'),
                        ),
                      ],
                    ),
                  ),
                )
              : s == null
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                  children: [
                    Text(
                      s.title,
                      style: readingStyle(
                        settings,
                        scale: 1.25,
                        weight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Tap a picture to hear it.',
                      style: TextStyle(color: t.ink.withValues(alpha: .7)),
                    ),
                    const SizedBox(height: 12),
                    for (var i = 0; i < s.cards.length; i++) ...[
                      Material(
                        color: const Color(0xFF2F6FED).withValues(
                          alpha: speaker.isSpeaking('$id-$i') ? .22 : .09,
                        ),
                        borderRadius: BorderRadius.circular(22),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(22),
                          onTap: () => speaker.toggle('$id-$i', _say(i)),
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Row(
                              children: [
                                if (s.steps)
                                  CircleAvatar(
                                    radius: 14,
                                    backgroundColor: const Color(0xFF2F6FED),
                                    child: Text(
                                      '${i + 1}',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                const SizedBox(width: 8),
                                Text(
                                  s.cards[i].emoji,
                                  style: const TextStyle(fontSize: 56),
                                ),
                                const SizedBox(width: 14),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        s.cards[i].label,
                                        style: readingStyle(
                                          settings,
                                          scale: 1.1,
                                          weight: FontWeight.w800,
                                        ),
                                      ),
                                      if (s.cards[i].detail.isNotEmpty)
                                        Text(
                                          s.cards[i].detail,
                                          style: readingStyle(
                                            settings,
                                            scale: .85,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (s.steps && i < s.cards.length - 1)
                        Center(
                          child: Icon(
                            Icons.arrow_downward_rounded,
                            color: t.ink.withValues(alpha: .4),
                          ),
                        ),
                      const SizedBox(height: 8),
                    ],
                  ],
                ),
          bottomNavigationBar: s == null
              ? null
              : SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                    child: Row(
                      children: [
                        Expanded(
                          child: FilledButton.icon(
                            style: FilledButton.styleFrom(
                              minimumSize: const Size.fromHeight(56),
                            ),
                            icon: Icon(
                              speaker.isSpeaking(id)
                                  ? Icons.stop_rounded
                                  : Icons.play_arrow_rounded,
                            ),
                            label: Text(
                              speaker.isSpeaking(id)
                                  ? tr('Stop')
                                  : tr('Listen'),
                              style: const TextStyle(fontSize: 18),
                            ),
                            onPressed: () => speaker.toggle(
                              id,
                              [for (var i = 0; i < s.cards.length; i++) _say(i)]
                                  .join('\n\n'),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        FilledButton.tonalIcon(
                          style: FilledButton.styleFrom(
                            minimumSize: const Size(0, 56),
                          ),
                          icon: const Icon(Icons.alarm_add_rounded),
                          label: Text(tr('Remind me')),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => RemindScreen(
                                text: widget.text,
                                title: s.title,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
        );
      },
    );
  }
}
