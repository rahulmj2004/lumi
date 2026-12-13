import 'dart:convert';

import 'package:http/http.dart' as http;

import 'settings.dart';

class KeyTerm {
  final String term;
  final String meaning;
  const KeyTerm(this.term, this.meaning);
  Map<String, dynamic> toJson() => {'term': term, 'meaning': meaning};
  factory KeyTerm.fromJson(Map<String, dynamic> j) =>
      KeyTerm('${j['term'] ?? ''}', '${j['meaning'] ?? ''}');
}

class Simplified {
  final String title;
  final String text;
  final List<KeyTerm> keyTerms;
  const Simplified(this.title, this.text, this.keyTerms);
}

/// A step from a notice: what to do, a 2-4 word label and an icon for a picture card, and the deadline.
class NoticeStep {
  final String what, short, icon, by, byIso;
  const NoticeStep(this.what, this.short, this.icon, this.by, this.byIso);
}

/// A notice explained: the calm answer first, picture steps, then the details.
class Notice {
  final String title, what, who, simplified, calm;
  final bool actionNeeded;
  final List<NoticeStep> todo;
  final List<({String date, String iso, String what})> dates;
  final List<KeyTerm> keyTerms;
  final List<({String phrase, String meaning})> vague;
  const Notice({
    required this.title,
    required this.what,
    required this.who,
    required this.todo,
    required this.dates,
    required this.simplified,
    required this.keyTerms,
    this.calm = '',
    this.actionNeeded = false,
    this.vague = const [],
  });

  factory Notice.fromJson(Map j) {
    String s(Object? v) => v == null ? '' : '$v'.trim();
    String iso(Object? v) =>
        RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(s(v)) ? s(v) : '';
    List<Map> l(Object? v) =>
        (v is List ? v : const []).whereType<Map>().toList();
    final todo = [
      for (final t in l(j['todo']))
        if (s(t['do']).isNotEmpty)
          NoticeStep(
            s(t['do']),
            s(t['short']).isEmpty ? s(t['do']) : s(t['short']),
            s(t['icon']),
            s(t['by']),
            iso(t['byIso']),
          ),
    ];
    return Notice(
      title: s(j['title']).isEmpty ? 'Notice' : s(j['title']),
      calm: s(j['calm']),
      actionNeeded: j['actionNeeded'] is bool
          ? j['actionNeeded'] as bool
          : todo.isNotEmpty,
      what: s(j['what']),
      who: s(j['who']),
      todo: todo,
      dates: [
        for (final d in l(j['dates']))
          if (s(d['date']).isNotEmpty)
            (date: s(d['date']), iso: iso(d['iso']), what: s(d['what'])),
      ],
      simplified: s(j['simplified']),
      keyTerms: [
        for (final k in l(j['keyTerms']))
          if (s(k['term']).isNotEmpty) KeyTerm(s(k['term']), s(k['meaning'])),
      ],
      vague: [
        for (final v in l(j['vague']))
          if (s(v['phrase']).isNotEmpty)
            (phrase: s(v['phrase']), meaning: s(v['meaning'])),
      ],
    );
  }
}

/// Hard text as a short picture story.
class PictureStory {
  final String title;
  final bool steps;
  final List<({String emoji, String label, String detail})> cards;
  const PictureStory(this.title, this.steps, this.cards);
  factory PictureStory.fromJson(Map j) =>
      PictureStory('${j['title'] ?? 'In pictures'}', j['kind'] == 'steps', [
        for (final c
            in (j['cards'] is List ? j['cards'] as List : const [])
                .whereType<Map>())
          if ('${c['label'] ?? ''}'.trim().isNotEmpty)
            (
              emoji: '${c['emoji'] ?? '•'}'.trim().isEmpty
                  ? '•'
                  : '${c['emoji']}'.trim(),
              label: '${c['label']}'.trim(),
              detail: '${c['detail'] ?? ''}'.trim(),
            ),
      ]);
}

/// Something to be reminded about, found in any text.
class ReminderDraft {
  String what, iso, by;
  bool keep = true;
  ReminderDraft(this.what, this.iso, this.by);
}

class AiException implements Exception {
  final String message;
  AiException(this.message);
  @override
  String toString() => message;
}

/// AI calls (Claude by default, Gemini optional), prompted for readers with dyslexia.
class Ai {
  final Settings settings;
  Ai(this.settings);

  static const _style = '''
You help people with dyslexia read. Write for them:
- Short sentences (about 8-14 words). One idea per sentence.
- Common, everyday words. Explain any hard word you must keep.
- Active voice. No idioms, no sarcasm, no long lists of numbers.
- Short paragraphs (2-3 sentences). Use simple bullet points for steps.
- Keep every important fact, date, amount and instruction. Never invent facts.''';

  String get _levelRule => switch (settings.level) {
    'Very simple' => 'Aim for a reading age of about 8 years.',
    'Standard' => 'Aim for a reading age of about 14 years. Keep more detail.',
    _ => 'Aim for a reading age of about 11 years.',
  };

  /// Which language to write in. English needs no rule.
  String get _langRule {
    const names = {
      'ml': 'Malayalam (മലയാളം)',
      'hi': 'Hindi (हिन्दी)',
      'ta': 'Tamil (தமிழ்)',
    };
    final name = names[settings.lang];
    if (name == null) return '';
    return '\nWrite ALL your text (every JSON string value, including titles, terms and meanings) in $name, in its own script. '
        'Use the simple, everyday spoken language people use at home, not formal or literary words. '
        'Keep numbers, dates, amounts, names and website names exactly as written. '
        'Every sentence and every short phrase must be in that language. Inside a sentence you may keep a single common English word '
        'that people say every day (exam, fee, online, hall ticket, college), but never a whole English phrase or sentence. '
        'In "terms", the term is a hard word from the ORIGINAL text, and the meaning is in the chosen language.';
  }

  Future<String> _generate(
    String system,
    String user, {
    Map<String, dynamic>? schema,
  }) => switch (settings.provider) {
    'Gemini' => _gemini(system, user, json: schema != null),
    'Claude' => _claude(system, user, schema: schema),
    'Grok' => _grok(system, user, json: schema != null),
    _ => _groq(system, user, json: schema != null),
  };

  /// xAI Grok (OpenAI-compatible chat completions).
  Future<String> _grok(String system, String user, {bool json = false}) async {
    if (!settings.hasGrok) {
      throw AiException('Add your xAI (Grok) API key in Settings first.');
    }
    final headers = {
      'Authorization': 'Bearer ${settings.grokKey}',
      'Content-Type': 'application/json',
    };
    if (settings.grokModel.trim().isEmpty) {
      final model = await _newestGrokModel(headers);
      settings.update((x) => x.grokModel = model);
    }
    final res = await http
        .post(
          Uri.parse('https://api.x.ai/v1/chat/completions'),
          headers: headers,
          body: jsonEncode({
            'model': settings.grokModel,
            'temperature': 0.3,
            if (json) 'response_format': {'type': 'json_object'},
            'messages': [
              {'role': 'system', 'content': system},
              {'role': 'user', 'content': user},
            ],
          }),
        )
        .timeout(const Duration(seconds: 60));
    final body = jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode != 200) {
      String? msg;
      if (body is Map && body['error'] is Map)
        msg = body['error']['message'] as String?;
      if (body is Map && body['error'] is String) msg = body['error'] as String;
      if (res.statusCode == 404 ||
          (msg ?? '').toLowerCase().contains('model')) {
        settings.update((x) => x.grokModel = ''); // re-detect next time
      }
      throw AiException(switch (res.statusCode) {
        401 || 403 =>
          'xAI API key is not valid or has no credit. Check it in Settings.',
        429 => 'Grok is busy (rate limit). Wait a moment and try again.',
        _ => 'Grok error ${res.statusCode}${msg != null ? ': $msg' : ''}',
      });
    }
    final text = (body['choices']?[0]?['message']?['content'] as String?) ?? '';
    if (text.trim().isEmpty)
      throw AiException('Grok returned no text. Try again.');
    return text;
  }

  /// Asks xAI which models this key can use and picks the newest Grok text model.
  Future<String> _newestGrokModel(Map<String, String> headers) async {
    final res = await http
        .get(Uri.parse('https://api.x.ai/v1/models'), headers: headers)
        .timeout(const Duration(seconds: 20));
    if (res.statusCode != 200) {
      throw AiException(
        res.statusCode == 401 || res.statusCode == 403
            ? 'xAI API key is not valid. Check it in Settings.'
            : 'Could not load Grok models (${res.statusCode}).',
      );
    }
    final models =
        ((jsonDecode(res.body)['data'] as List?) ?? []).whereType<Map>().where((
          m,
        ) {
          final id = '${m['id']}'.toLowerCase();
          return id.startsWith('grok') &&
              !RegExp(r'image|imagine|vision|video|audio|voice|embed')
                  .hasMatch(id);
        }).toList()..sort(
          (a, b) => ((b['created'] ?? 0) as num).compareTo(
            (a['created'] ?? 0) as num,
          ),
        );
    if (models.isEmpty)
      throw AiException('No Grok text model is available for this key.');
    return '${models.first['id']}';
  }

  /// Groq (OpenAI-compatible chat completions). Very fast.
  Future<String> _groq(String system, String user, {bool json = false}) async {
    if (!settings.hasGroq) {
      throw AiException('Add your Groq API key in Settings first.');
    }
    final res = await http
        .post(
          Uri.parse('https://api.groq.com/openai/v1/chat/completions'),
          headers: {
            'Authorization': 'Bearer ${settings.groqKey}',
            'Content-Type': 'application/json',
          },
          body: jsonEncode({
            'model': settings.groqModel,
            'temperature': 0.3,
            if (settings.groqModel.startsWith('openai/gpt-oss'))
              'reasoning_effort': 'low',
            if (json) 'response_format': {'type': 'json_object'},
            'messages': [
              {'role': 'system', 'content': system},
              {'role': 'user', 'content': user},
            ],
          }),
        )
        .timeout(const Duration(seconds: 45));
    final body = jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode != 200) {
      String? msg;
      if (body is Map && body['error'] is Map)
        msg = body['error']['message'] as String?;
      throw AiException(switch (res.statusCode) {
        401 => 'Groq API key is not valid. Check it in Settings.',
        429 => 'Groq is busy (rate limit). Wait a moment and try again.',
        _ => 'Groq error ${res.statusCode}${msg != null ? ': $msg' : ''}',
      });
    }
    final text = (body['choices']?[0]?['message']?['content'] as String?) ?? '';
    if (text.trim().isEmpty)
      throw AiException('Groq returned no text. Try again.');
    return text;
  }

  /// Claude Messages API (raw HTTP: there is no official Dart SDK).
  Future<String> _claude(
    String system,
    String user, {
    Map<String, dynamic>? schema,
  }) async {
    if (!settings.hasClaude) {
      throw AiException('Add your Claude API key in Settings first.');
    }
    final res = await http
        .post(
          Uri.parse('https://api.anthropic.com/v1/messages'),
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': settings.claudeKey,
            'anthropic-version': '2026-10-21',
            // If a safety classifier declines, the API retries on a fallback model in the same call.
            'anthropic-beta': 'server-side-fallback-2026-07-01',
          },
          body: jsonEncode({
            'model': settings.claudeModel,
            'max_tokens': 16000,
            'fallbacks': 'default',
            'system': system,
            'output_config': {
              // Rewriting text is a simple task: low effort keeps it fast on a phone.
              'effort': 'low',
              if (schema != null)
                'format': {'type': 'json_schema', 'schema': schema},
            },
            'messages': [
              {'role': 'user', 'content': user},
            ],
          }),
        )
        .timeout(const Duration(seconds: 90));
    final body = jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode != 200) {
      String? msg;
      if (body is Map && body['error'] is Map)
        msg = body['error']['message'] as String?;
      throw AiException(switch (res.statusCode) {
        401 => 'Claude API key is not valid. Check it in Settings.',
        429 => 'Too many requests to Claude. Wait a moment and try again.',
        _ => 'Claude error ${res.statusCode}${msg != null ? ': $msg' : ''}',
      });
    }
    if (body['stop_reason'] == 'refusal') {
      throw AiException('Claude could not help with this text.');
    }
    final text = ((body['content'] as List?) ?? [])
        .where((b) => b['type'] == 'text')
        .map((b) => b['text'] as String)
        .join();
    if (text.trim().isEmpty)
      throw AiException('Claude returned no text. Try again.');
    return text;
  }

  Future<String> _gemini(
    String system,
    String user, {
    bool json = false,
  }) async {
    if (!settings.hasGemini) {
      throw AiException('Add your Gemini API key in Settings first.');
    }
    final uri = Uri.parse(
      'https://generativelanguage.googleapis.com/v1beta/models/${settings.geminiModel}:generateContent',
    );
    final res = await http
        .post(
          uri,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': settings.geminiKey,
          },
          body: jsonEncode({
            'systemInstruction': {
              'parts': [
                {'text': system},
              ],
            },
            'contents': [
              {
                'role': 'user',
                'parts': [
                  {'text': user},
                ],
              },
            ],
            'generationConfig': {
              'temperature': 0.3,
              if (json) 'responseMimeType': 'application/json',
            },
          }),
        )
        .timeout(const Duration(seconds: 45));
    if (res.statusCode != 200) {
      String msg = 'Gemini error ${res.statusCode}';
      try {
        msg = '$msg: ${jsonDecode(res.body)['error']['message']}';
      } catch (_) {}
      throw AiException(msg);
    }
    final body = jsonDecode(res.body);
    final parts = body['candidates']?[0]?['content']?['parts'] as List?;
    final text = parts?.map((p) => p['text'] ?? '').join() ?? '';
    if (text.trim().isEmpty)
      throw AiException('Gemini returned no text. Try again.');
    return text;
  }

  static const _simplifySchema = {
    'type': 'object',
    'properties': {
      'title': {'type': 'string'},
      'simplified': {'type': 'string'},
      'keyTerms': {
        'type': 'array',
        'items': {
          'type': 'object',
          'properties': {
            'term': {'type': 'string'},
            'meaning': {'type': 'string'},
          },
          'required': ['term', 'meaning'],
          'additionalProperties': false,
        },
      },
    },
    'required': ['title', 'simplified', 'keyTerms'],
    'additionalProperties': false,
  };

  /// Calls the Lumi proxy, which holds the AI keys.
  Future<Map<String, dynamic>> _lumi(
    String path,
    Map<String, dynamic> body,
  ) async {
    final http.Response res;
    try {
      res = await http
          .post(
            Uri.parse(
              '${Settings.lumiServer.replaceAll(RegExp(r'/+$'), '')}$path',
            ),
            headers: {
              'Content-Type': 'application/json',
              'X-Lumi-Device': settings.deviceId,
              if (Settings.lumiToken.isNotEmpty)
                'X-Lumi-Token': Settings.lumiToken,
            },
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 60));
    } catch (_) {
      throw AiException(
        'Could not reach Lumi. Check your internet connection. You can still listen to the text.',
      );
    }
    Map<String, dynamic> j = {};
    try {
      j = Map<String, dynamic>.from(
        jsonDecode(utf8.decode(res.bodyBytes)) as Map,
      );
    } catch (_) {}
    if (res.statusCode != 200)
      throw AiException(
        '${j['error'] ?? 'Lumi server error ${res.statusCode}'}',
      );
    return j;
  }

  Future<Simplified> simplify(String original) async {
    if (settings.provider == 'Lumi') {
      final j = await _lumi('/simplify', {
        'text': original,
        'level': settings.level,
        'lang': settings.lang,
      });
      return Simplified(
        '${j['title'] ?? 'Simplified text'}',
        '${j['simplified'] ?? ''}'.trim(),
        ((j['keyTerms'] as List?) ?? [])
            .whereType<Map>()
            .map((m) => KeyTerm.fromJson(Map<String, dynamic>.from(m)))
            .where((k) => k.term.isNotEmpty)
            .toList(),
      );
    }
    final raw = await _generate(
      '$_style\n$_levelRule$_langRule\n'
          'Reply ONLY with JSON: {"title": string (max 6 words), '
          '"simplified": string (the rewritten text, paragraphs separated by \\n\\n), '
          '"keyTerms": [{"term": string, "meaning": string (one short sentence)}] (0-6 hard words from the original)}',
      'Rewrite this text so it is easy to read:\n\n"""\n$original\n"""',
      schema: _simplifySchema,
    );
    try {
      final cleaned = raw
          .replaceAll(RegExp(r'^```(json)?|```$', multiLine: true), '')
          .trim();
      final j = jsonDecode(cleaned) as Map<String, dynamic>;
      return Simplified(
        '${j['title'] ?? 'Simplified text'}',
        '${j['simplified'] ?? ''}'.trim(),
        ((j['keyTerms'] as List?) ?? [])
            .whereType<Map>()
            .map((m) => KeyTerm.fromJson(Map<String, dynamic>.from(m)))
            .where((k) => k.term.isNotEmpty)
            .toList(),
      );
    } catch (_) {
      return Simplified('Simplified text', raw.trim(), const []);
    }
  }

  static const _icons =
      'register, pay, date, document, exam, upload, sign, visit, call, read, submit, attend, check, print, email, photo, collect, info';

  Future<PictureStory> pictures(String text) async {
    if (text.length > 8000) text = text.substring(0, 8000);
    if (settings.provider == 'Lumi') {
      return PictureStory.fromJson(
        await _lumi('/pictures', {
          'text': text,
          'level': settings.level,
          'lang': settings.lang,
        }),
      );
    }
    final raw = await _generate(
      '$_style\n$_levelRule$_langRule\n'
          'Turn the text into a picture story for someone who finds reading very hard. Use 3 to 6 cards. '
          'Each card is ONE idea: one emoji that shows it clearly, a label of 2 to 5 words, and one short sentence. '
          'Keep every important number, date and amount exactly. Never invent anything.\n'
          'Reply ONLY with JSON: {"title": string, "kind": "steps" | "facts", "cards": [{"emoji": string, "label": string, "detail": string}]}',
      'Text:\n"""\n$text\n"""',
    );
    return PictureStory.fromJson(_json(raw));
  }

  Future<(List<ReminderDraft>, String)> makeReminder(String text) async {
    final now = DateTime.now();
    final today =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    Map j;
    if (settings.provider == 'Lumi') {
      j = await _lumi('/make-reminder', {
        'text': text,
        'today': today,
        'lang': settings.lang,
      });
    } else {
      j = _json(
        await _generate(
          '$_style$_langRule\nToday is $today. The person wants a reminder about the text below. '
              'Find the things they need to do and the date for each. Work out relative dates ("next Friday", "within 7 days") from today. '
              'If there is no date, use "" and say so in "note". '
              'Reply ONLY with JSON: {"items": [{"what": string (short instruction, max 12 words), "iso": string (YYYY-MM-DD or ""), "by": string}], "note": string}',
          'Text:\n"""\n$text\n"""',
        ),
      );
    }
    final items = [
      for (final i
          in (j['items'] is List ? j['items'] as List : const [])
              .whereType<Map>())
        if ('${i['what'] ?? ''}'.trim().isNotEmpty)
          ReminderDraft(
            '${i['what']}'.trim(),
            RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch('${i['iso']}')
                ? '${i['iso']}'
                : '',
            // keep the deadline words only if the text really uses them
            text.toLowerCase().contains('${i['by'] ?? ''}'.toLowerCase().trim())
                ? '${i['by'] ?? ''}'.trim()
                : '',
          ),
    ];
    return (items, '${j['note'] ?? ''}');
  }

  Map _json(String raw) {
    final m = RegExp(r'\{[\s\S]*\}').firstMatch(raw);
    try {
      return jsonDecode(m?.group(0) ?? raw) as Map;
    } catch (_) {
      return const {};
    }
  }

  Future<Notice> notice(String text) async {
    if (text.length > 16000) text = text.substring(0, 16000);
    if (settings.provider == 'Lumi') {
      return Notice.fromJson(
        await _lumi('/notice', {
          'text': text,
          'level': settings.level,
          'lang': settings.lang,
        }),
      );
    }
    final raw = await _generate(
      '$_style\n$_levelRule$_langRule\n'
          'This is an official notice (for example from a university, school or government office). '
          'People with cognitive disabilities need to know quickly what it means for them. '
          'Copy every date, amount, fee and deadline exactly. Never invent anything that is not in the notice.\n'
          'Reply ONLY with JSON: {"title": string (max 6 words), '
          '"actionNeeded": boolean, "calm": string (ONE short calm sentence answering "Do I need to do anything?"), '
          '"what": string (one sentence: what this notice is about), '
          '"who": string (one sentence: who it is for; "Everyone" if not said), '
          '"todo": [{"do": string (a short instruction starting with a verb), "short": string (2-4 words), "icon": one of $_icons, '
          '"by": string (the LAST date to do it, as written, or ""), "byIso": string (YYYY-MM-DD or "")}] (0-5, only things the reader must do), '
          'A date when something starts or opens is NOT a deadline: put it in "do" and keep "by" for the last date. '
          '"dates": [{"date": string, "iso": string (YYYY-MM-DD or ""), "what": string}] (0-6), '
          '"vague": [{"phrase": string (copied exactly), "meaning": string (plain meaning, or say honestly that no exact date/amount is given)}] (0-5), '
          '"simplified": string (the whole notice rewritten simply, paragraphs separated by \\n\\n), '
          '"keyTerms": [{"term": string, "meaning": string}] (0-6)}',
      'Simplify this notice:\n\n"""\n$text\n"""',
    );
    final m = RegExp(r'\{[\s\S]*\}').firstMatch(raw);
    try {
      return Notice.fromJson(jsonDecode(m?.group(0) ?? raw) as Map);
    } catch (_) {
      return Notice(
        title: 'Notice',
        what: '',
        who: '',
        todo: const [],
        dates: const [],
        simplified: raw.trim(),
        keyTerms: const [],
      );
    }
  }

  Future<String> ask(String context, String question) async {
    if (settings.provider == 'Lumi') {
      final j = await _lumi('/ask', {
        'context': context,
        'question': question,
        'level': settings.level,
        'lang': settings.lang,
      });
      return '${j['answer'] ?? ''}';
    }
    return _generate(
      '$_style\n$_levelRule$_langRule\nAnswer the question about the text. '
          'If the text does not contain the answer, say so simply. Plain text only, no markdown.',
      'Text:\n"""\n$context\n"""\n\nQuestion: $question',
    );
  }
}
