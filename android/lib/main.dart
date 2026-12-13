import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'app_state.dart';
import 'screens/home_screen.dart';
import 'screens/library_screen.dart';
import 'screens/notice_screen.dart';
import 'screens/pictures_screen.dart';
import 'screens/remind_screen.dart';
import 'screens/reminders_screen.dart';
import 'screens/reader_screen.dart';
import 'screens/settings_screen.dart';
import 'services/native_bridge.dart';

final navigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Future.wait([settings.load(), library.load()]);
  runApp(const LumiApp());
}

void openRequest(LumiRequest r) {
  speaker.stop();
  final nav = navigatorKey.currentState;
  if (nav == null) return;
  nav.popUntil((route) => route.isFirst);
  nav.push(
    MaterialPageRoute(
      builder: (_) => r.type == 'reminders'
          ? const RemindersScreen()
          : r.type == 'remind' && (r.text ?? '').trim().isNotEmpty
          ? RemindScreen(text: r.text!.trim())
          : r.type == 'pictures' && (r.text ?? '').trim().isNotEmpty
          ? PicturesScreen(text: r.text!.trim())
          : r.type == 'notice' && r.uri != null
          ? NoticeScreen(uri: r.uri!, source: r.source)
          : ReaderScreen(request: r),
    ),
  );
}

class LumiApp extends StatefulWidget {
  const LumiApp({super.key});

  @override
  State<LumiApp> createState() => _LumiAppState();
}

class _LumiAppState extends State<LumiApp> {
  @override
  void initState() {
    super.initState();
    // Requests from the floating bubble / "Simplify with Lumi" menu.
    NativeBridge.listen(openRequest);
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final pending = await NativeBridge.takePending();
      if (pending != null) openRequest(pending);
    });
  }

  @override
  Widget build(BuildContext context) {
    const seed = Color(0xFF7C5CFF);
    return MaterialApp(
      title: 'Lumi',
      navigatorKey: navigatorKey,
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: seed,
          surface: const Color(0xFFFFFDF7),
        ),
        textTheme: GoogleFonts.lexendTextTheme(),
        useMaterial3: true,
      ),
      home: const Shell(),
    );
  }
}

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int tab = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [
      HomeScreen(openSettings: () => setState(() => tab = 2)),
      const LibraryScreen(),
      const SettingsScreen(),
    ];
    const titles = ['Lumi', 'Library', 'Settings'];
    return Scaffold(
      appBar: AppBar(
        title: Text(
          titles[tab],
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      body: IndexedStack(index: tab, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) {
          speaker.stop();
          setState(() => tab = i);
        },
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_rounded), label: 'Home'),
          NavigationDestination(
            icon: Icon(Icons.bookmarks_rounded),
            label: 'Library',
          ),
          NavigationDestination(
            icon: Icon(Icons.tune_rounded),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}
