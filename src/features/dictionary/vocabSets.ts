// Ready-made vocabulary sets for the "Add new words" sheet. Hand-curated:
// do not regenerate from a model. Each word is looked up when the learner
// adds the set, so the list holds only headwords.

export interface VocabSet {
  id: string;
  title: string;
  level: string;
  words: string[];
}

export const VOCAB_SETS: VocabSet[] = [
  {
    id: 'everyday-a2',
    title: 'Everyday life',
    level: 'A2',
    words: [
      'neighbor', 'appointment', 'schedule', 'receipt', 'grocery', 'commute', 'borrow', 'recipe',
      'reminder', 'delivery', 'invite', 'household', 'laundry', 'budget', 'reserve',
    ],
  },
  {
    id: 'travel-b1',
    title: 'Travel',
    level: 'B1',
    words: [
      'itinerary', 'luggage', 'destination', 'departure', 'souvenir', 'customs', 'passport', 'sightseeing',
      'accommodation', 'layover', 'currency', 'boarding', 'excursion', 'refund', 'landmark',
    ],
  },
  {
    id: 'work-b1',
    title: 'Work and office',
    level: 'B1',
    words: [
      'deadline', 'colleague', 'proposal', 'negotiate', 'recruit', 'promotion', 'resign', 'overtime',
      'supervisor', 'workload', 'feedback', 'delegate', 'salary', 'agenda', 'invoice',
    ],
  },
  {
    id: 'academic-b2',
    title: 'Academic core',
    level: 'B2',
    words: [
      'hypothesis', 'evidence', 'significant', 'analyze', 'approach', 'consequence', 'inequality', 'emphasize',
      'framework', 'phenomenon', 'bias', 'interpret', 'sustain', 'criteria', 'theory',
    ],
  },
  {
    id: 'tech-b2',
    title: 'Technology',
    level: 'B2',
    words: [
      'algorithm', 'database', 'encrypt', 'bandwidth', 'prototype', 'deploy', 'interface', 'automation',
      'firmware', 'latency', 'scalable', 'debug', 'network', 'storage', 'upgrade',
    ],
  },
  {
    id: 'verbs-c1',
    title: 'Useful verbs',
    level: 'C1',
    words: [
      'undermine', 'mitigate', 'advocate', 'acknowledge', 'perceive', 'alleviate', 'foster', 'hinder',
      'justify', 'reinforce', 'overlook', 'enhance', 'compel', 'conceive', 'dismiss',
    ],
  },
];

// Removes duplicates (case-insensitive) so one set never makes two cards.
export function uniqueWords(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const key = w.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(w.trim());
  }
  return out;
}
