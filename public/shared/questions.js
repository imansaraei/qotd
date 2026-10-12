// Pure question logic shared by the browser app and the Worker.

const PLACEHOLDERS = { 'پارتنر': 'partner', partner: 'partner', 'اسم': 'name', name: 'name' };

export function fill(text, { name, partner }) {
  const values = { name, partner };
  return text.replace(/\{([^{}]+)\}/g, (match, key) => {
    const field = PLACEHOLDERS[key.trim()];
    return field ? values[field] : match;
  });
}

export function pickQuestion(questions, excludeId = null, rng = Math.random) {
  const active = questions.filter((q) => q.active);
  if (active.length === 0) return null;
  const others = active.filter((q) => q.id !== excludeId);
  const pool = others.length > 0 ? others : active;
  return pool[Math.floor(rng() * pool.length)];
}

export function visibleFollowUps(followUps, mainAnswer) {
  const score = Number(mainAnswer);
  return [...followUps]
    .sort((a, b) => a.position - b.position)
    .filter((f) => f.max_score == null || score <= f.max_score);
}
