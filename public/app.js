import { h, api, faDigits, faDate, OfflineError } from './ui.js';
import { fill, visibleFollowUps } from './shared/questions.js';
import { reminderSupport, notificationPermission, isSubscribed, enableReminders, disableReminders, refreshSubscription } from './reminders.js';

const root = document.getElementById('app');
const PROFILE_KEY = 'qotd.profile';
const LAST_QUESTION_KEY = 'qotd.lastQuestion';
const REMINDER_ASKED_KEY = 'qotd.reminderAsked';
// Coming back to the app after at least this long shows a new question.
const RESUME_AFTER_MS = 60 * 1000;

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
const hasProfile = () => Boolean(profile?.deviceId && profile.name && profile.partner);

// Incremented on every screen change; async loaders ignore their result if the user has moved on.
let navigation = 0;

// True while an answer is being sent; every button on the screen is disabled so navigation can't drop the result.
let submitting = false;

// What is on screen ('setup' | 'loading' | 'question' | 'done' | 'history' | 'error'); 'question' also holds its state.
let view = { name: 'setup' };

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
  view = { name: 'error' };
  screen(h('div', { class: 'card' },
    h('p', { tabindex: '-1', 'data-focus': true }, err instanceof OfflineError ? 'اینترنت وصل نیست. وقتی وصل شدی دوباره امتحان کن.' : err.message),
    h('button', { class: 'primary', onclick: retry }, 'دوباره')));
}

function showSetup(editing = false) {
  const name = h('input', { id: 'name', required: true, maxlength: 40, autocomplete: 'given-name', value: profile?.name ?? '' });
  const partner = h('input', { id: 'partner', required: true, maxlength: 40, value: profile?.partner ?? '' });
  const error = h('p', { class: 'error', role: 'alert' });
  view = { name: 'setup' };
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
    editing && h('button', { class: 'ghost', type: 'button', onclick: showQuestion }, 'انصراف')),
  editing && reminderSettings(),
  editing && h('p', { class: 'muted' }, h('a', { class: 'muted', href: '/admin' }, 'پنل ادمین')));
}

async function showQuestion() {
  view = { name: 'loading' };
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

  view = { name: 'question', state };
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
  view = { name: 'done' };
  screen(h('section', { class: 'card center' },
    h('p', { class: 'question', tabindex: '-1', 'data-focus': true }, 'ممنون! جوابت ثبت شد 💛'),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: showQuestion }, 'یه سوال دیگه'),
      h('button', { onclick: showHistory }, 'جواب‌های من'))),
  reminderCard());
}

const INSTALL_HINT = 'برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن';

// Asked once, on the done screen: either answer (or seeing the install hint) sets qotd.reminderAsked.
function reminderCard() {
  if (storage.get(REMINDER_ASKED_KEY)) return null;
  const support = reminderSupport();
  if (support === 'ios-needs-install') {
    storage.set(REMINDER_ASKED_KEY, true);
    return h('section', { class: 'card' }, h('p', { class: 'lead' }, INSTALL_HINT));
  }
  if (support !== 'supported' || notificationPermission() !== 'default') return null;

  const message = h('p', { class: 'error', role: 'alert' });
  const yes = h('button', {
    class: 'primary',
    onclick: async () => {
      storage.set(REMINDER_ASKED_KEY, true);
      yes.disabled = no.disabled = true;
      message.textContent = '';
      try {
        await enableReminders(profile.deviceId);
        card.replaceChildren(h('p', { class: 'lead', role: 'status' }, 'یادآوری روشن شد ✓ هر روز ساعت ۱۰ صبح و ۱۰ شب.'));
      } catch (err) {
        message.textContent = err.message;
        yes.disabled = no.disabled = false;
      }
    },
  }, 'آره');
  const no = h('button', { class: 'ghost', onclick: () => { storage.set(REMINDER_ASKED_KEY, true); card.remove(); } }, 'نه، ممنون');
  const card = h('section', { class: 'card' },
    h('p', { class: 'lead' }, 'یادآوری روزانه بفرستم؟ (۱۰ صبح و ۱۰ شب)'),
    message,
    h('div', { class: 'actions' }, yes, no));
  return card;
}

// The reminder switch on the settings screen.
function reminderSettings() {
  const support = reminderSupport();
  if (support === 'unsupported') return null;
  if (support === 'ios-needs-install') return h('section', { class: 'card' }, h('p', { class: 'muted' }, INSTALL_HINT));

  const toggle = h('input', { type: 'checkbox', role: 'switch', id: 'reminders', disabled: true });
  const hint = h('p', { class: 'hint' });
  const message = h('p', { class: 'error', role: 'alert' });
  const blocked = () => {
    if (notificationPermission() !== 'denied') return false;
    toggle.checked = false;
    toggle.disabled = true;
    hint.textContent = 'اجازه‌ی اعلان رو از تنظیمات گوشی بده';
    return true;
  };

  toggle.addEventListener('change', async () => {
    const on = toggle.checked;
    toggle.disabled = true;
    message.textContent = '';
    try {
      if (on) await enableReminders(profile.deviceId);
      else await disableReminders();
    } catch (err) {
      toggle.checked = !on;
      message.textContent = err.message;
    }
    if (!blocked()) toggle.disabled = false;
  });

  if (!blocked()) {
    isSubscribed()
      .then((on) => { toggle.checked = on; })
      .catch(() => {})
      .finally(() => { toggle.disabled = false; });
  }

  return h('section', { class: 'card' },
    h('label', { class: 'check', for: 'reminders' }, toggle, 'یادآوری روزانه (۱۰ صبح و ۱۰ شب)'),
    hint,
    message);
}

async function showHistory() {
  view = { name: 'history' };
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

function hasDraft(state) {
  return state.main.trim() !== '' || Object.values(state.followUps).some((answer) => answer.trim() !== '');
}

// Coming back to the app shows a new question, unless that would throw away something typed or being edited.
function mayReplaceOnResume() {
  if (!hasProfile() || submitting || view.name === 'setup') return false;
  return !(view.name === 'question' && hasDraft(view.state));
}

let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
  hiddenAt = null;
  if (away >= RESUME_AFTER_MS && navigator.onLine !== false && mayReplaceOnResume()) showQuestion();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
    .then(() => (hasProfile() ? refreshSubscription(profile.deviceId) : null))
    .catch(() => {});
  // The reminder was tapped while the app was open: the user asked for a new question, so any draft goes.
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'new-question' && hasProfile() && !submitting) showQuestion();
  });
}

if (hasProfile()) showQuestion();
else showSetup();

// Opened from a reminder: the start above already loads a new question; drop ?new=1 so a reload stays clean.
if (new URLSearchParams(location.search).has('new')) history.replaceState(null, '', '/');
