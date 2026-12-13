import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../app_state.dart';
import '../services/i18n.dart';
import '../services/native_bridge.dart';
import '../services/settings.dart';
import 'notice_screen.dart';
import 'reminders_screen.dart';
import 'reader_screen.dart';

class HomeScreen extends StatefulWidget {
  final VoidCallback openSettings;
  const HomeScreen({super.key, required this.openSettings});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  bool serviceOn = false;
  bool switchOn =
      false; // accessibility switch is on, but the service may not be running
  bool bubbleOn = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refresh();
  }

  Future<void> _refresh() async {
    final s = await NativeBridge.serviceEnabled();
    final sw = await NativeBridge.serviceEnabledInSettings();
    final b = await NativeBridge.bubbleEnabled();
    if (!mounted) return;
    setState(() {
      serviceOn = s;
      switchOn = sw;
      bubbleOn = b;
    });
  }

  void _open(LumiRequest r) => Navigator.push(
    context,
    MaterialPageRoute(builder: (_) => ReaderScreen(request: r)),
  );

  Future<void> _pick(ImageSource src) async {
    final img = await ImagePicker().pickImage(
      source: src,
      imageQuality: 92,
      maxWidth: 2400,
    );
    if (img == null) return;
    _open(
      LumiRequest(
        type: 'image',
        imagePath: img.path,
        source: src == ImageSource.camera ? 'camera' : 'gallery',
      ),
    );
  }

  Future<void> _notice() async {
    final uri = await NativeBridge.pickNotice();
    if (uri == null || !mounted) return;
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => NoticeScreen(uri: uri)),
    );
  }

  Future<void> _paste() async {
    final ctrl = TextEditingController();
    final text = await showModalBottomSheet<String>(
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
          children: [
            TextField(
              controller: ctrl,
              autofocus: true,
              minLines: 5,
              maxLines: 10,
              decoration: const InputDecoration(
                hintText: 'Paste or type any text…',
              ),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(52),
              ),
              icon: const Icon(Icons.auto_awesome),
              label: const Text('Make it easy to read'),
              onPressed: () => Navigator.pop(ctx, ctrl.text),
            ),
          ],
        ),
      ),
    );
    if (text != null && text.trim().isNotEmpty) {
      _open(LumiRequest(type: 'text', text: text, source: 'paste'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: settings,
      builder: (context, _) => ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(28),
              gradient: const LinearGradient(
                colors: [Color(0xFF7C5CFF), Color(0xFF2EC4B6)],
              ),
            ),
            child: const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '✦ Lumi',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 30,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                SizedBox(height: 6),
                Text(
                  'Your reading helper, in every app.\nSimplify. Listen. Ask.',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 17,
                    height: 1.5,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(
            'Language / ഭാഷ',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              for (final e in lumiLanguages.entries)
                ChoiceChip(
                  label: Text(e.value, style: const TextStyle(fontSize: 16)),
                  selected: settings.lang == e.key,
                  onSelected: (_) => settings.update((x) => x.lang = e.key),
                ),
            ],
          ),
          const SizedBox(height: 22),
          Text('Set up', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          _step(
            done: serviceOn,
            icon: Icons.bubble_chart_rounded,
            title: serviceOn || !switchOn
                ? 'Turn on the Lumi bubble'
                : 'The bubble stopped',
            subtitle: serviceOn
                ? 'The bubble floats over every app. Drag it anywhere.'
                : switchOn
                ? 'This can happen after an update. In Accessibility, turn "Lumi reading bubble" off, then on again.'
                : 'Settings → Accessibility → Lumi reading bubble → On',
            action: serviceOn
                ? null
                : (
                    switchOn ? 'Fix' : 'Turn on',
                    NativeBridge.openAccessibilitySettings,
                  ),
          ),
          if (serviceOn)
            SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 8),
              title: const Text('Show bubble'),
              value: bubbleOn,
              onChanged: (v) async {
                await NativeBridge.setBubbleEnabled(v);
                setState(() => bubbleOn = v);
              },
            ),
          if (settings.provider != 'Lumi')
            _step(
              done: settings.hasAi,
              icon: Icons.key_rounded,
              title: 'Add your ${settings.provider} API key',
              subtitle: settings.hasAi
                  ? '${settings.provider} is ready to simplify text.'
                  : 'Needed to simplify text and answer questions.',
              action: settings.hasAi ? null : ('Add key', widget.openSettings),
            ),
          _step(
            done: settings.elevenReady,
            icon: Icons.record_voice_over_rounded,
            title: 'Natural voice (optional)',
            subtitle: settings.elevenReady ? 'ElevenLabs voice is on.' : 'Add an ElevenLabs key for a natural voice. The phone voice works offline.',
            action: settings.elevenReady ? null : ('Add', widget.openSettings),
          ),
          const SizedBox(height: 22),
          Text(
            'Read something now',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 10),
          Material(
            color: const Color(0xFFFFE9A8),
            borderRadius: BorderRadius.circular(22),
            child: InkWell(
              borderRadius: BorderRadius.circular(22),
              onTap: _notice,
              child: const Padding(
                padding: EdgeInsets.all(18),
                child: Row(
                  children: [
                    Icon(
                      Icons.description_rounded,
                      size: 36,
                      color: Color(0xFF2B2622),
                    ),
                    SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Make a notice easy',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF2B2622),
                            ),
                          ),
                          SizedBox(height: 2),
                          Text(
                            'PDF or photo. See what to do and by when.',
                            style: TextStyle(
                              fontSize: 15,
                              color: Color(0xFF2B2622),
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
          const SizedBox(height: 10),
          Material(
            color: const Color(0xFFDCE7FD),
            borderRadius: BorderRadius.circular(22),
            child: InkWell(
              borderRadius: BorderRadius.circular(22),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const RemindersScreen()),
              ),
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Row(
                  children: [
                    const Icon(
                      Icons.alarm_rounded,
                      size: 36,
                      color: Color(0xFF2F6FED),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            tr('My reminders'),
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF1F2A44),
                            ),
                          ),
                          const SizedBox(height: 2),
                          const Text(
                            'Deadlines Lumi will remind you about',
                            style: TextStyle(
                              fontSize: 15,
                              color: Color(0xFF1F2A44),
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
          const SizedBox(height: 10),
          GridView.count(
            crossAxisCount: 3,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            children: [
              _tile(
                Icons.photo_camera_rounded,
                'Camera',
                cs.primaryContainer,
                () => _pick(ImageSource.camera),
              ),
              _tile(
                Icons.image_rounded,
                'Photo',
                cs.tertiaryContainer,
                () => _pick(ImageSource.gallery),
              ),
              _tile(
                Icons.content_paste_rounded,
                'Paste',
                cs.secondaryContainer,
                _paste,
              ),
            ],
          ),
          const SizedBox(height: 22),
          Card(
            elevation: 0,
            color: cs.surfaceContainerHighest,
            child: const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'Tip: select text in any app (Chrome, PDFs, messages) and choose '
                '"Simplify with Lumi" from the menu. Or tap the ✦ bubble → "Scan screen" for text inside pictures. '
                'Got a notice on WhatsApp? Share the PDF → Lumi.',
                style: TextStyle(height: 1.5),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _step({
    required bool done,
    required IconData icon,
    required String title,
    required String subtitle,
    (String, VoidCallback)? action,
  }) {
    final cs = Theme.of(context).colorScheme;
    return Card(
      elevation: 0,
      color: done
          ? cs.primaryContainer.withValues(alpha: 0.5)
          : cs.surfaceContainerHighest,
      margin: const EdgeInsets.symmetric(vertical: 5),
      child: ListTile(
        leading: Icon(
          done ? Icons.check_circle_rounded : icon,
          color: done ? Colors.green.shade600 : cs.primary,
        ),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Text(subtitle),
        trailing: action == null
            ? null
            : FilledButton(onPressed: action.$2, child: Text(action.$1)),
      ),
    );
  }

  Widget _tile(IconData icon, String label, Color color, VoidCallback onTap) =>
      Material(
        color: color,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: onTap,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 34),
              const SizedBox(height: 8),
              Text(
                label,
                style: const TextStyle(
                  fontWeight: FontWeight.w600,
                  fontSize: 16,
                ),
              ),
            ],
          ),
        ),
      );
}
