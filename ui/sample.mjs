// Invented projects and people, laid out around today, for "See an example" and for tests.
import {
  addItems,
  addLog,
  addRelease,
  changeItems,
  emptyDoc,
  personId,
  rulesFor,
  toDay,
  toText
} from '../src/core.mjs'

export function sampleDoc(today) {
  const doc = emptyDoc()
  const rules = rulesFor('none')
  const day = (n) => toText(today + n)
  const work = (n) => (rules.isOff(today + n) ? toText(rules.addWorkdays(today + n, 1)) : day(n))
  for (const name of ['release-bot', 'design-bot', 'build-bot', 'growth-bot']) personId(doc, name)
  for (const name of ['Claude Code', 'Codex']) personId(doc, name, 'agent')

  const next = addRelease(
    doc,
    {
      title: 'Atlas 2.1',
      project: 'Atlas',
      start: work(4),
      reviewDays: 3,
      due: day(6),
      note: 'Offline maps for walking trips\nShould be out before the holiday weekend.',
      steps: [
        { title: 'Design', role: 'design', who: 'design-bot', start: day(1) },
        { title: 'Build', role: 'build', who: 'build-bot', start: day(2), end: day(3) },
        { title: 'Review code', who: 'Claude Code', start: day(3) },
        { title: 'Test on a phone', role: 'test', who: 'you', start: work(4) }
      ]
    },
    'release-bot',
    rules
  )
  const sent = [
    ['Lantern 1.4', 'Lantern', -1, 'Night mode and larger text'],
    ['Atlas 2.0', 'Atlas', 0, 'New home screen']
  ]
  for (const [title, project, n, note] of sent) {
    addRelease(
      doc,
      { title, project, start: day(n), reviewDays: 3, note, state: 'in review', highlight: false },
      'release-bot',
      rules
    )
  }
  const later = [
    ['Field Notes 3.0', 'Field Notes', 14, 'Shared notebooks', 'design-bot', 'build-bot'],
    ['Lantern 1.5', 'Lantern', 21, 'Reading goals', 'design-bot', 'Codex'],
    ['Atlas 2.2', 'Atlas', 28, 'Saved routes', 'design-bot', 'build-bot'],
    ['Field Notes 3.1', 'Field Notes', 42, 'Search in photos', 'design-bot', 'build-bot'],
    ['Lantern 2.0', 'Lantern', 77, 'A new library', 'design-bot', 'build-bot'],
    ['Atlas 3.0', 'Atlas', 112, 'Trips with friends', 'design-bot', 'build-bot']
  ]
  for (const [title, project, n, note, designer, builder] of later) {
    addRelease(
      doc,
      {
        title,
        project,
        start: day(n),
        reviewDays: 3,
        note,
        steps: [
          { title: 'Design', role: 'design', who: designer, start: day(n - 7), end: day(n - 6) },
          { title: 'Build', role: 'build', who: builder, start: day(n - 3), end: day(n - 1) }
        ]
      },
      'release-bot',
      rules
    )
  }
  addItems(
    doc,
    [
      { title: 'Lantern 1.3 is live', project: 'Lantern', start: day(-2), who: null, role: 'milestone' },
      {
        title: 'No releases',
        kind: 'period',
        start: day(33),
        end: day(39),
        note: 'The store is closed for reviews.'
      }
    ],
    'release-bot'
  )
  addItems(
    doc,
    [
      ...[1, 2, 3].map((n) => ({ title: `Video ${n} for Lantern`, project: 'Lantern', start: day(n) })),
      { title: 'Write the launch post', project: 'Website', start: day(6), end: day(8) },
      { title: 'New front page', project: 'Website', start: day(16), end: day(20) }
    ],
    'growth-bot'
  )
  addItems(
    doc,
    [
      ...[3, 10, 17, 24].map((n) => ({ title: 'Plan the week', who: 'you', start: day(n), time: '15:00' })),
      {
        title: 'Try the new onboarding',
        who: 'you',
        project: 'Field Notes',
        start: day(0),
        time: '10:30',
        minutes: 90
      },
      {
        title: 'Choose a name for the notebook feature',
        who: 'you',
        project: 'Field Notes',
        note: 'design-bot has three ideas.'
      },
      { title: 'Refresh the screenshots', project: 'Atlas', who: 'design-bot' }
    ],
    'you'
  )
  addLog(doc, 'growth-bot', 'added three video days for Lantern')
  changeItems(
    doc,
    [{ id: next.release.id, start: toText(toDay(next.release.start) - 1) }],
    {
      by: 'release-bot',
      title: 'Can we submit Atlas 2.1 a day earlier?',
      why: 'It is due before the review is likely to end. An earlier start gives the store more time.'
    },
    rules,
    today
  )
  addLog(doc, 'release-bot', 'asked: Can we submit Atlas 2.1 a day earlier?')
  return doc
}
