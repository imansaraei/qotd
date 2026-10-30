// Pure question logic shared by the browser app and the Worker.

const PLACEHOLDERS = { 'پارتنر': 'partner', partner: 'partner', 'اسم': 'name', name: 'name' };

export function fill(text, { name, partner }) {
  const values = { name, partner };
  return text.replace(/\{([^{}]+)\}/g, (match, key) => {
    const field = PLACEHOLDERS[key.trim()];
    return field ? values[field] : match;
  });
}

export function pickQuestion(questions, excludeId = null, dyadType = 'all', rng = Math.random) {
  let actualDyadType = dyadType;
  let actualRng = rng;
  if (typeof dyadType === 'function') {
    actualRng = dyadType;
    actualDyadType = 'all';
  }
  const active = questions.filter(
    (q) =>
      q.active &&
      (!q.dyad_type || q.dyad_type === 'all' || !actualDyadType || actualDyadType === 'all' || q.dyad_type === actualDyadType),
  );
  if (active.length === 0) return null;
  const others = active.filter((q) => (q.id ?? q.question_id) !== excludeId);
  const pool = others.length > 0 ? others : active;
  return pool[Math.floor(actualRng() * pool.length)];
}

export function visibleFollowUps(followUps, mainAnswer) {
  const score = Number(mainAnswer);
  return [...followUps]
    .sort((a, b) => a.position - b.position)
    .filter((f) => f.max_score == null || score <= f.max_score);
}
