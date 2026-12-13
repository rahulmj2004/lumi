import 'services/ai.dart';
import 'services/library.dart';
import 'services/settings.dart';
import 'services/speaker.dart';

/// App-wide singletons (kept simple for a hackathon-sized app).
final settings = Settings();
final library = Library();
final speaker = Speaker(settings);
final ai = Ai(settings);
