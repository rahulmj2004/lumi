import 'package:flutter/material.dart';

import '../app_state.dart';
import 'reader_screen.dart';

class LibraryScreen extends StatelessWidget {
  const LibraryScreen({super.key});

  String _when(DateTime d) {
    final diff = DateTime.now().difference(d);
    if (diff.inMinutes < 1) return 'just now';
    if (diff.inHours < 1) return '${diff.inMinutes} min ago';
    if (diff.inDays < 1) return '${diff.inHours} h ago';
    return '${d.day}/${d.month}/${d.year}';
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([library, speaker]),
      builder: (context, _) {
        if (library.entries.isEmpty) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(32),
              child: Text(
                'Nothing saved yet.\nTap the bookmark on any reading to keep it here.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 17, height: 1.6),
              ),
            ),
          );
        }
        return ListView.separated(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          itemCount: library.entries.length,
          separatorBuilder: (_, _) => const SizedBox(height: 10),
          itemBuilder: (context, i) {
            final e = library.entries[i];
            final pid = 'lib-${e.id}';
            return Dismissible(
              key: ValueKey(e.id),
              direction: DismissDirection.endToStart,
              background: Container(
                alignment: Alignment.centerRight,
                padding: const EdgeInsets.only(right: 24),
                decoration: BoxDecoration(
                  color: Colors.red.shade100,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: const Icon(Icons.delete_outline),
              ),
              onDismissed: (_) => library.remove(e.id),
              child: Card(
                elevation: 0,
                color: Theme.of(context).colorScheme.surfaceContainerHighest,
                child: ListTile(
                  contentPadding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                  title: Text(
                    e.title,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 17,
                    ),
                  ),
                  subtitle: Text(
                    '${sourceLabels[e.source] ?? e.source} · ${_when(e.createdAt)}\n${e.simplified.isEmpty ? e.original : e.simplified}',
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                  ),
                  isThreeLine: true,
                  trailing: IconButton(
                    iconSize: 32,
                    icon: Icon(
                      speaker.isSpeaking(pid)
                          ? Icons.stop_circle_rounded
                          : Icons.play_circle_fill_rounded,
                    ),
                    onPressed: () => speaker.toggle(
                      pid,
                      e.simplified.isEmpty ? e.original : e.simplified,
                    ),
                  ),
                  onTap: () {
                    speaker.stop();
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => ReaderScreen(entry: e)),
                    );
                  },
                ),
              ),
            );
          },
        );
      },
    );
  }
}
