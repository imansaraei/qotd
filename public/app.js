import { h, api, faDigits, faDate, OfflineError } from './ui.js';
import { fill, visibleFollowUps } from './shared/questions.js';

const root = document.getElementById('app');
const PROFILE_KEY = 'qotd.profile';
const LAST_QUESTION_KEY = 'qotd.lastQuestion';

// localStorage can throw (private mode, blocked storage); the app still works for this visit.
const storage = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep going in memory */ }
  },
};

let profile = storage.get(PROFILE_KEY);

// Incremented on every screen change; async loaders ignore their result if the user has moved on.
let navigation = 0;

// True while an answer is being sent; every button on the screen is disabled so navigation can't drop the result.
let submitting = false;

function header() {
  return h('header', { class: 'bar' },
    h('h1', {}, 'سوال روز'),
    profile && h('nav', {},
      h('button', { class: 'icon', 'aria-label': 'جواب‌های من', onclick: showHistory }, '🗂'),
      h('button', { class: 'icon', 'aria-label': 'تنظیمات', onclick: () => showSetup(true) }, '⚙︎')));
}

function screen(...children) {
  navigation++;
  root.replaceChildren(header(), h('main', { class: 'screen' }, ...children));
  // replaceChildren drops focus to <body>; move it to the first focus target of the new screen.
  document.querySelector('[data-focus]')?.focus();
}

function showError(err, retry) {
  screen(h('div', { class: 'card' },
    h('p', { tabindex: '-1', 'data-focus': true }, err instanceof OfflineError ? 'اینترنت وصل نیست. وقتی وصل شدی دوباره امتحان کن.' : err.message),
    h('button', { class: 'primary', onclick: retry }, 'دوباره')));
}

function showSetup(editing = false) {
  const name = h('input', { id: 'name', required: true, maxlength: 40, autocomplete: 'given-name', value: profile?.name ?? '' });
  const partner = h('input', { id: 'partner', required: true, maxlength: 40, value: profile?.partner ?? '' });
  const error = h('p', { class: 'error', role: 'alert' });
  screen(h('form', {
    class: 'card',
    onsubmit: (event) => {
      event.preventDefault();
      const next = { deviceId: profile?.deviceId ?? crypto.randomUUID(), name: name.value.trim(), partner: partner.value.trim() };
      if (!next.name || !next.partner) {
        error.textContent = 'هر دو اسم لازمه.';
        return;
      }
      profile = next;
      storage.set(PROFILE_KEY, profile);
      showQuestion();
    },
  },
    h('p', { class: 'lead', tabindex: '-1', 'data-focus': true }, editing ? 'اسم‌ها رو عوض کن' : 'سلام! قبل از شروع بگو:'),
    h('label', { for: 'name' }, 'اسم تو'), name,
    h('label', { for: 'partner' }, 'اسم پارتنرت'), partner,
    error,
    h('button', { class: 'primary', type: 'submit' }, editing ? 'ذخیره' : 'شروع'),
    editing && h('button', { class: 'ghost', type: 'button', onclick: showQuestion }, 'انصراف')));
}

async function showQuestion() {
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال آوردن سوال…'));
  const token = navigation;
  try {
    const last = storage.get(LAST_QUESTION_KEY);
    const { question } = await api(`/api/question${last ? `?exclude=${last}` : ''}`);
    if (token !== navigation) return;
    storage.set(LAST_QUESTION_KEY, question.id);
    ask({ question, step: 0, main: '', followUps: {} });
  } catch (err) {
    if (token === navigation) showError(err, showQuestion);
  }
}

// Step 0 is the main question; later steps are the follow-ups visible for the current main answer.
// Before a scale question is answered, '0' makes every follow-up count, so the dots show the maximum.
function steps(state) {
  const followUps = visibleFollowUps(state.question.follow_ups, state.main || '0');
  return [
    { text: state.question.text, scale: state.question.answer_type === 'scale' },
    ...followUps.map((f) => ({ id: f.id, text: f.text, scale: false })),
  ];
}

function ask(state) {
  const all = steps(state);
  const step = all[state.step];
  const isLast = state.step === all.length - 1;
  const value = () => (state.step === 0 ? state.main : state.followUps[step.id] ?? '');
  const setValue = (v) => { if (state.step === 0) state.main = v; else state.followUps[step.id] = v; };
  const error = h('p', { class: 'error', role: 'alert' });

  const input = step.scale
    ? h('div', { class: 'scale', role: 'group', 'aria-label': 'امتیاز' },
      [1, 2, 3, 4, 5].map((n) => {
        const selected = value() === String(n);
        return h('button', {
          type: 'button', 'aria-pressed': String(selected), class: selected ? 'selected' : null,
          onclick: () => { setValue(String(n)); ask(state); document.querySelector('.scale .selected')?.focus(); },
        }, faDigits(n));
      }))
    : h('textarea', {
      rows: 5, maxlength: 2000, placeholder: 'جوابت رو اینجا بنویس…', 'aria-label': 'جواب', value: value(),
      oninput: (event) => setValue(event.target.value),
    });

  const next = h('button', {
    class: 'primary',
    onclick: () => {
      if (!value().trim()) {
        error.textContent = 'اول جواب بده 🙂';
        return;
      }
      if (isLast) submit(state, next, error);
      else ask({ ...state, step: state.step + 1 });
    },
  }, isLast ? 'ثبت' : 'بعدی');

  screen(h('section', { class: 'card' },
    all.length > 1 && h('div', { class: 'dots', 'aria-hidden': 'true' }, all.map((_, i) => h('span', { class: i <= state.step ? 'on' : null }))),
    h('p', { class: 'question', tabindex: '-1', 'data-focus': !!step.scale || null }, fill(step.text, profile)),
    input,
    error,
    h('div', { class: 'actions' },
      next,
      state.step > 0 && h('button', { class: 'ghost', onclick: () => ask({ ...state, step: state.step - 1 }) }, 'قبلی'),
      state.step === 0 && h('button', { class: 'ghost', onclick: showQuestion }, 'یه سوال دیگه'))));
  if (!step.scale) input.focus();
}

function setBusy(busy) {
  submitting = busy;
  for (const button of root.querySelectorAll('button')) button.disabled = busy;
}

async function submit(state, button, error) {
  setBusy(true);
  const token = navigation;
  try {
    await api('/api/answers', {
      method: 'POST',
      body: {
        device_id: profile.deviceId,
        user_name: profile.name,
        partner_name: profile.partner,
        question_id: state.question.id,
        answer: state.main.trim(),
        follow_ups: steps(state).slice(1).map((s) => ({ id: s.id, answer: (state.followUps[s.id] ?? '').trim() })),
      },
    });
    submitting = false;
    if (token === navigation) showDone();
  } catch (err) {
    if (token !== navigation) return;
    setBusy(false);
    if (err.status === 409) {
      error.replaceChildren(err.message, ' ', h('button', { class: 'primary', type: 'button', onclick: showQuestion }, 'یه سوال دیگه'));
    } else {
      error.textContent = err instanceof OfflineError ? 'اینترنت وصل نیست. جوابت پاک نشده، دوباره بزن.' : err.message;
    }
  }
}

function showDone() {
  screen(h('section', { class: 'card center' },
    h('p', { class: 'question', tabindex: '-1', 'data-focus': true }, 'ممنون! جوابت ثبت شد 💛'),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: showQuestion }, 'یه سوال دیگه'),
      h('button', { onclick: showHistory }, 'جواب‌های من'))));
}

async function showHistory() {
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری…'));
  const token = navigation;
  try {
    const { answers } = await api(`/api/answers/mine?device=${encodeURIComponent(profile.deviceId)}`);
    if (token !== navigation) return;
    screen(
      h('div', { class: 'row' }, h('h2', { tabindex: '-1', 'data-focus': true }, 'جواب‌های من'), h('button', { class: 'ghost', onclick: showQuestion }, 'برگشت')),
      answers.length === 0
        ? h('p', { class: 'muted' }, 'هنوز جوابی ثبت نکردی.')
        : answers.map((a) => h('article', { class: 'card answer' },
          h('time', { datetime: a.created_at }, faDate(a.created_at)),
          h('h3', {}, a.question_text),
          h('p', {}, faDigits(a.answer)),
          a.follow_ups.map((f) => h('div', { class: 'follow' }, h('h4', {}, f.question), h('p', {}, f.answer))))));
  } catch (err) {
    if (token === navigation) showError(err, showHistory);
  }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

if (profile?.deviceId && profile.name && profile.partner) showQuestion();
else showSetup();
