import { readFile } from 'node:fs/promises';

const directory = new URL('../lessons/', import.meta.url);
const read = name => readFile(new URL(name, directory), 'utf8');
const readBank = async name => JSON.parse(await read(name));

const reviews = {
  'lop-5-on-tap-hoc-ki-1': {
    1: [3, 11], 2: [2, 11, 13], 3: [1, 14, 20], 4: [5, 13, 14],
    5: [1, 13], 6: [7, 9, 19], 7: [9, 12], '8a': [2, 17]
  },
  'lop-5-on-tap-hoc-ki-2': {
    '9a': [5, 19], 10: [1, 13], 11: [5, 8, 14], 12: [5, 6],
    13: [2, 7, 20], 14: [1, 3, 19], 15: [1, 9, 16], 16: [12, 15]
  }
};

function parseEdits(source) {
  const banks = new Map();
  let bank;
  for (const line of source.split(/\r?\n/).filter(Boolean)) {
    const section = /^\[([a-z0-9-]+)\]$/.exec(line);
    if (section) {
      const suffix = section[1];
      const id = suffix === 'lap-trinh-scratch-co-ban' ? `lop-5-${suffix}` : `lop-5-bai-${suffix}`;
      if (banks.has(id)) throw new Error(`Duplicate section: ${id}`);
      bank = new Map();
      banks.set(id, bank);
      continue;
    }
    const [rawIndex, question, correct, a, b, c, explanation, ...extra] = line.split('|');
    const index = Number(rawIndex) - 1;
    if (!bank || !Number.isInteger(index) || index < 0 || index >= 20 || bank.has(index) ||
        extra.length || ![question, correct, a, b, c, explanation].every(field => field?.trim())) {
      throw new Error(`Invalid question edit: ${line}`);
    }
    bank.set(index, { question, options: [correct, a, b, c], correctIndex: 0, explanation });
  }
  return banks;
}

export async function grade5FoundationLessons() {
  const edits = parseEdits(await read('grade5-foundation-edits.txt'));
  const ids = (await readBank('index.json')).filter(id => id.startsWith('lop-5-'));
  const originals = await Promise.all(ids.map(id => readBank(`${id}.json`)));
  const banks = new Map(originals.map(({ id, questions }) => [
    id, questions.map((question, index) => edits.get(id)?.get(index) ?? question)
  ]));

  for (const [id, selection] of Object.entries(reviews)) {
    banks.set(id, Object.entries(selection).flatMap(([suffix, numbers]) =>
      numbers.map(number => banks.get(`lop-5-bai-${suffix}`)[number - 1])
    ));
  }

  return originals.map(({ id, lessonTitle, timeLimitSeconds }, lessonIndex) => ({
    id,
    grade: 5,
    title: lessonTitle,
    minutes: timeLimitSeconds / 60,
    questions: banks.get(id).map((question, index) => {
      const correctIndex = (index * 3 + lessonIndex) % 4;
      const options = question.options.slice();
      const [correct] = options.splice(question.correctIndex, 1);
      options.splice(correctIndex, 0, correct);
      return { ...question, options, correctIndex };
    })
  }));
}
