import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/settings.dart';
import '../widgets/reading_text.dart';

class SettingsScreen extends StatelessWidget {
  final bool standalone;
  const SettingsScreen({super.key, this.standalone = false});

  @override
  Widget build(BuildContext context) {
    final body = ListenableBuilder(
      listenable: settings,
      builder: (context, _) {
        final s = settings;
        return ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
          children: [
            // Live preview
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: s.theme.background,
                borderRadius: BorderRadius.circular(22),
              ),
              child: const ReadingText(
                id: 'preview',
                text: 'This is how your text will look. Change the font, size and spacing until it feels easy.',
              ),
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                icon: const Icon(Icons.volume_up_rounded),
                label: const Text('Test voice'),
                onPressed: () => speaker.toggle(
                  'preview',
                  'This is how your text will look. Change the font, size and spacing until it feels easy.',
                ),
              ),
            ),
            _header(context, 'Reading'),
            const Text('Font'),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final f in readingFonts)
                  ChoiceChip(
                    label: Text(f),
                    selected: s.font == f,
                    onSelected: (_) => s.update((x) => x.font = f),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            const Text('Colours'),
            const SizedBox(height: 6),
            Wrap(
              spacing: 10,
              children: [
                for (var i = 0; i < readingThemes.length; i++)
                  GestureDetector(
                    onTap: () => s.update((x) => x.themeIndex = i),
                    child: Column(
                      children: [
                        CircleAvatar(
                          radius: 22,
                          backgroundColor: s.themeIndex == i
                              ? Theme.of(context).colorScheme.primary
                              : Colors.black12,
                          child: CircleAvatar(
                            radius: 19,
                            backgroundColor: readingThemes[i].background,
                            child: Text(
                              'Aa',
                              style: TextStyle(
                                color: readingThemes[i].ink,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          readingThemes[i].name,
                          style: const TextStyle(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
            _slider(
              'Text size',
              s.fontSize,
              14,
              34,
              (v) => s.update((x) => x.fontSize = v),
            ),
            _slider(
              'Letter spacing',
              s.letterSpacing,
              0,
              3,
              (v) => s.update((x) => x.letterSpacing = v),
            ),
            _slider(
              'Word spacing',
              s.wordSpacing,
              0,
              12,
              (v) => s.update((x) => x.wordSpacing = v),
            ),
            _slider(
              'Line spacing',
              s.lineHeight,
              1.2,
              2.6,
              (v) => s.update((x) => x.lineHeight = v),
            ),
            const SizedBox(height: 8),
            const Text('Language / ഭാഷ'),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              children: [
                for (final e in lumiLanguages.entries)
                  ChoiceChip(
                    label: Text(e.value),
                    selected: s.lang == e.key,
                    onSelected: (_) => s.update((x) => x.lang = e.key),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            const Text('How simple?'),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              children: [
                for (final l in readingLevels)
                  ChoiceChip(
                    label: Text(l),
                    selected: s.level == l,
                    onSelected: (_) => s.update((x) => x.level = l),
                  ),
              ],
            ),
            _header(context, 'Voice'),
            _slider(
              'Speed',
              s.speechRate,
              0.6,
              1.4,
              (v) => s.update((x) => x.speechRate = v),
              label: '${s.speechRate.toStringAsFixed(1)}×',
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Use ElevenLabs natural voice'),
              subtitle: const Text(
                'Falls back to the phone voice if offline or no key.',
              ),
              value: s.useEleven,
              onChanged: (v) => s.update((x) => x.useEleven = v),
            ),
            _field(
              'ElevenLabs API key',
              s.elevenKey,
              (v) => s.update((x) => x.elevenKey = v),
              secret: true,
            ),
            _field(
              'ElevenLabs voice ID',
              s.elevenVoice,
              (v) => s.update((x) => x.elevenVoice = v),
            ),
            _header(context, 'AI'),
            Wrap(
              spacing: 8,
              children: [
                for (final p in [
                  if (s.hasLumiServer) 'Lumi',
                  'Groq',
                  'Grok',
                  'Claude',
                  'Gemini',
                ])
                  ChoiceChip(
                    label: Text(p == 'Lumi' ? 'Lumi (free)' : p),
                    selected: s.provider == p,
                    onSelected: (_) => s.update((x) => x.provider = p),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (s.provider == 'Lumi') ...[
              const Text('Works straight away. No account or key needed.'),
              const SizedBox(height: 4),
              const Text(
                'Have your own key? Pick another service above.',
                style: TextStyle(fontSize: 13),
              ),
            ] else if (s.provider == 'Groq') ...[
              _field(
                'Groq API key',
                s.groqKey,
                (v) => s.update((x) => x.groqKey = v),
                secret: true,
                help: 'console.groq.com → API keys',
              ),
              _field(
                'Groq model',
                s.groqModel,
                (v) => s.update((x) => x.groqModel = v),
              ),
            ] else if (s.provider == 'Grok') ...[
              _field(
                'xAI (Grok) API key',
                s.grokKey,
                (v) => s.update((x) => x.grokKey = v),
                secret: true,
                help: 'console.x.ai → API keys',
              ),
              _field(
                'Grok model (leave empty = newest)',
                s.grokModel,
                (v) => s.update((x) => x.grokModel = v),
              ),
            ] else if (s.provider == 'Claude') ...[
              _field(
                'Claude API key',
                s.claudeKey,
                (v) => s.update((x) => x.claudeKey = v),
                secret: true,
                help: 'Create one at platform.claude.com → API keys',
              ),
              _field(
                'Claude model',
                s.claudeModel,
                (v) => s.update((x) => x.claudeModel = v),
              ),
            ] else ...[
              _field(
                'Gemini API key',
                s.geminiKey,
                (v) => s.update((x) => x.geminiKey = v),
                secret: true,
                help: 'Free key: aistudio.google.com/apikey',
              ),
              _field(
                'Gemini model',
                s.geminiModel,
                (v) => s.update((x) => x.geminiModel = v),
              ),
            ],
          ],
        );
      },
    );
    if (!standalone) return body;
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: body,
    );
  }

  Widget _header(BuildContext context, String t) => Padding(
    padding: const EdgeInsets.only(top: 26, bottom: 10),
    child: Text(
      t,
      style: Theme.of(context).textTheme.titleLarge
          ?.copyWith(fontWeight: FontWeight.w700),
    ),
  );

  Widget _slider(
    String title,
    double value,
    double min,
    double max,
    ValueChanged<double> onChanged, {
    String? label,
  }) => Padding(
    padding: const EdgeInsets.only(top: 10),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(title),
            const Spacer(),
            Text(
              label ?? value.toStringAsFixed(1),
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ],
        ),
        Slider(
          value: value.clamp(min, max),
          min: min,
          max: max,
          onChanged: onChanged,
        ),
      ],
    ),
  );

  Widget _field(
    String label,
    String value,
    ValueChanged<String> onChanged, {
    bool secret = false,
    String? help,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      initialValue: value,
      obscureText: secret,
      autocorrect: false,
      enableSuggestions: false,
      decoration: InputDecoration(
        labelText: label,
        helperText: help,
        border: const OutlineInputBorder(),
      ),
      onChanged: onChanged,
    ),
  );
}
