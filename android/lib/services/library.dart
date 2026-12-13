import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'ai.dart';

class QA {
  final String question;
  final String answer;
  const QA(this.question, this.answer);
  Map<String, dynamic> toJson() => {'q': question, 'a': answer};
  factory QA.fromJson(Map<String, dynamic> j) => QA('${j['q']}', '${j['a']}');
}

class Entry {
  final String id;
  final DateTime createdAt;
  final String source;
  final String title;
  final String original;
  final String simplified;
  final List<KeyTerm> keyTerms;
  final List<QA> qa;

  Entry({
    required this.id,
    required this.createdAt,
    required this.source,
    required this.title,
    required this.original,
    required this.simplified,
    required this.keyTerms,
    required this.qa,
  });

  Map<String, dynamic> toJson() => {
    'id': id,
    'createdAt': createdAt.toIso8601String(),
    'source': source,
    'title': title,
    'original': original,
    'simplified': simplified,
    'keyTerms': keyTerms.map((k) => k.toJson()).toList(),
    'qa': qa.map((q) => q.toJson()).toList(),
  };

  factory Entry.fromJson(Map<String, dynamic> j) => Entry(
    id: j['id'],
    createdAt: DateTime.parse(j['createdAt']),
    source: j['source'] ?? 'menu',
    title: j['title'] ?? 'Saved text',
    original: j['original'] ?? '',
    simplified: j['simplified'] ?? '',
    keyTerms: ((j['keyTerms'] as List?) ?? [])
        .map((m) => KeyTerm.fromJson(Map<String, dynamic>.from(m)))
        .toList(),
    qa: ((j['qa'] as List?) ?? [])
        .map((m) => QA.fromJson(Map<String, dynamic>.from(m)))
        .toList(),
  );
}

/// Saved readings, stored on the device.
class Library extends ChangeNotifier {
  late SharedPreferences _p;
  List<Entry> entries = [];

  Future<void> load() async {
    _p = await SharedPreferences.getInstance();
    final raw = _p.getString('library');
    if (raw != null) {
      try {
        entries = (jsonDecode(raw) as List)
            .map((m) => Entry.fromJson(Map<String, dynamic>.from(m)))
            .toList();
      } catch (_) {}
    }
    notifyListeners();
  }

  bool contains(String id) => entries.any((e) => e.id == id);

  void save(Entry e) {
    entries.removeWhere((x) => x.id == e.id);
    entries.insert(0, e);
    _persist();
  }

  void remove(String id) {
    entries.removeWhere((x) => x.id == id);
    _persist();
  }

  void _persist() {
    _p.setString(
      'library',
      jsonEncode(entries.map((e) => e.toJson()).toList()),
    );
    notifyListeners();
  }
}
