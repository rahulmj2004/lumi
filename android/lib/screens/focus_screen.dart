import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/i18n.dart';
import '../widgets/reading_text.dart';

/// Focus mode (ADHD, brain injury): one paragraph at a time, big, with progress and nothing else on screen.
class FocusScreen extends StatefulWidget {
  final List<String> parts;
  const FocusScreen({super.key, required this.parts});

  @override
  State<FocusScreen> createState() => _FocusScreenState();
}

class _FocusScreenState extends State<FocusScreen> {
  int i = 0;
  String get _id => 'focus-$i';

  @override
  void dispose() {
    speaker.stop();
    super.dispose();
  }

  void _go(int to) {
    speaker.stop();
    setState(() => i = to.clamp(0, widget.parts.length));
  }

  @override
  Widget build(BuildContext context) {
    final n = widget.parts.length;
    final done = i >= n;
    return ListenableBuilder(
      listenable: Listenable.merge([settings, speaker]),
      builder: (context, _) {
        final t = settings.theme;
        return Scaffold(
          backgroundColor: t.background,
          appBar: AppBar(
            backgroundColor: t.background,
            foregroundColor: t.ink,
            title: Text(
              done ? '🎉' : tr('{a} of {b}', {'a': '${i + 1}', 'b': '$n'}),
            ),
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(8),
              child: LinearProgressIndicator(
                value: done ? 1 : (i + 1) / n,
                minHeight: 8,
                color: const Color(0xFFF28C28),
              ),
            ),
          ),
          body: GestureDetector(
            onHorizontalDragEnd: (d) {
              final v = d.primaryVelocity ?? 0;
              if (v < -200) _go(i + 1);
              if (v > 200) _go(i - 1);
            },
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: done
                    ? Column(
                        children: [
                          const Text('🎉', style: TextStyle(fontSize: 72)),
                          Text(
                            tr('You read it all!'),
                            style: readingStyle(
                              settings,
                              scale: 1.3,
                              weight: FontWeight.w800,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 20),
                          OutlinedButton(
                            onPressed: () => _go(0),
                            child: const Text('↺'),
                          ),
                        ],
                      )
                    : Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: const Color(0xFF2F6FED),
                            width: 3,
                          ),
                        ),
                        child: ReadingText(
                          id: _id,
                          text: widget.parts[i],
                          scale: 1.15,
                        ),
                      ),
              ),
            ),
          ),
          bottomNavigationBar: SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: Row(
                children: [
                  IconButton.filledTonal(
                    iconSize: 30,
                    onPressed: i == 0 ? null : () => _go(i - 1),
                    icon: const Icon(Icons.chevron_left_rounded),
                    tooltip: tr('Back'),
                  ),
                  const SizedBox(width: 10),
                  if (!done)
                    IconButton.filledTonal(
                      iconSize: 30,
                      onPressed: () => speaker.toggle(_id, widget.parts[i]),
                      icon: Icon(
                        speaker.isSpeaking(_id)
                            ? Icons.stop_rounded
                            : Icons.volume_up_rounded,
                      ),
                      tooltip: tr('Listen'),
                    ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(58),
                        backgroundColor: const Color(0xFF2F6FED),
                      ),
                      onPressed: done
                          ? () => Navigator.pop(context)
                          : () => _go(i + 1),
                      icon: Icon(
                        done
                            ? Icons.check_rounded
                            : Icons.chevron_right_rounded,
                        size: 30,
                      ),
                      label: Text(
                        done ? 'OK' : tr('Next'),
                        style: const TextStyle(fontSize: 19),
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
