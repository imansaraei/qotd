import { describe, it, expect } from 'vitest';
import { fill, pickQuestion, visibleFollowUps } from '../public/shared/questions.js';

describe('fill', () => {
  const names = { name: 'مریم', partner: 'علی' };

  it('replaces {پارتنر} with the partner name', () => {
    expect(fill('حالت با {پارتنر} چطوره؟', names)).toBe('حالت با علی چطوره؟');
  });

  it('replaces {اسم} with the user name', () => {
    expect(fill('{اسم} جان، سلام', names)).toBe('مریم جان، سلام');
  });

  it('accepts the English aliases', () => {
    expect(fill('{name} → {partner}', names)).toBe('مریم → علی');
  });

  it('replaces every occurrence and tolerates spaces inside braces', () => {
    expect(fill('{پارتنر} و { پارتنر }', names)).toBe('علی و علی');
  });

  it('leaves unknown placeholders untouched', () => {
    expect(fill('{فردا} با {پارتنر}', names)).toBe('{فردا} با علی');
  });
});

describe('pickQuestion', () => {
  const questions = [
    { id: 1, active: true },
    { id: 2, active: true },
    { id: 3, active: false },
  ];

  it('returns null when nothing is active', () => {
    expect(pickQuestion([])).toBeNull();
    expect(pickQuestion([{ id: 3, active: false }])).toBeNull();
  });

  it('uses the rng to choose among active questions only', () => {
    expect(pickQuestion(questions, null, () => 0).id).toBe(1);
    expect(pickQuestion(questions, null, () => 0.99).id).toBe(2);
  });

  it('never returns the excluded question when another is available', () => {
    expect(pickQuestion(questions, 1, () => 0).id).toBe(2);
    expect(pickQuestion(questions, 1, () => 0.99).id).toBe(2);
  });

  it('returns the excluded question when it is the only active one', () => {
    expect(pickQuestion([{ id: 1, active: true }], 1).id).toBe(1);
  });
});

describe('visibleFollowUps', () => {
  const followUps = [
    { id: 11, position: 1, max_score: 4 },
    { id: 10, position: 0, max_score: null },
  ];

  it('orders by position and keeps the conditional one when the score is low enough', () => {
    expect(visibleFollowUps(followUps, '4').map((f) => f.id)).toEqual([10, 11]);
  });

  it('drops the conditional one when the score is above max_score', () => {
    expect(visibleFollowUps(followUps, '5').map((f) => f.id)).toEqual([10]);
  });

  it('does not mutate its input', () => {
    visibleFollowUps(followUps, '1');
    expect(followUps.map((f) => f.id)).toEqual([11, 10]);
  });
});
