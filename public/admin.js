import { h, api, faDigits, faDate } from './ui.js';

const root = document.getElementById('admin');
let tab = 'questions';
// Incremented on every screen change; async loaders ignore their result if the admin has moved on.
let navigation = 0;
const answerFilter = { person: '', sort: 'desc' };

function layout(...children) {
  const tabButton = (name, label, show) => h('button', {
    class: tab === name ? 'tab active' : 'tab',
    onclick: () => { tab = name; guarded(show); },
  }, label);
  root.replaceChildren(
    h('header', { class: 'bar wide' },
      h('h1', {}, 'پنل ادمین'),
      h('nav', {},
        h('a', { href: '/' }, 'برگشت به برنامه'),
        tabButton('questions', 'سوال‌ها', showQuestions),
        tabButton('answers', 'جواب‌ها', showAnswers),
        h('button', { class: 'ghost', onclick: logout }, 'خروج'))),
    h('main', { class: 'screen wide' }, ...children));
  // replaceChildren drops focus to <body>; move it to the first focus target of the new screen.
  document.querySelector('[data-focus]')?.focus();
}

// Runs a screen loader; an expired session sends the admin back to the login form.
async function guarded(load) {
  // Starting a screen change makes every older in-flight request stale, so only the latest one renders.
  const token = ++navigation;
  try {
    await load();
  } catch (err) {
    if (token !== navigation) return;
    if (err.status === 401) showLogin('نشستت تموم شده، دوباره وارد شو.');
    else layout(h('p', { class: 'error', role: 'alert', tabindex: '-1', 'data-focus': true }, err.message));
  }
}

function showLogin(message = '') {
  navigation++;
  const password = h('input', { type: 'password', id: 'password', required: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'error', role: 'alert' }, message);
  root.replaceChildren(h('main', { class: 'screen' }, h('a', { href: '/' }, 'برگشت به برنامه'), h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        await api('/api/admin/login', { method: 'POST', body: { password: password.value } });
        tab = 'questions';
        guarded(showQuestions);
      } catch (err) {
        error.textContent = err.message;
      }
    },
  },
    h('h1', {}, 'ورود ادمین'),
    h('label', { for: 'password' }, 'رمز'), password,
    error,
    h('button', { class: 'primary', type: 'submit' }, 'ورود'))));
  password.focus();
}

async function logout() {
  await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
  showLogin();
}

async function showQuestions() {
  const token = navigation;
  const { questions } = await api('/api/admin/questions');
  if (token !== navigation) return;
  const reminderStatus = h('p', { class: 'muted', role: 'status' });
  const reminderButton = h('button', { onclick: () => sendTestReminder(reminderButton, reminderStatus) }, 'یادآوری آزمایشی برای این گوشی');
  layout(
    h('div', { class: 'row' },
      h('h2', { tabindex: '-1', 'data-focus': true }, `سوال‌ها (${faDigits(questions.length)})`),
      h('div', { class: 'actions' },
        reminderButton,
        h('button', { class: 'primary', onclick: () => editQuestion(null) }, 'سوال جدید'))),
    reminderStatus,
    questions.length === 0 && h('p', { class: 'muted' }, 'هنوز سوالی نیست.'),
    questions.map((q) => h('article', { class: q.active ? 'card' : 'card inactive' },
      h('p', { class: 'lead' }, q.text),
      h('p', { class: 'muted' }, [
        q.answer_type === 'scale' ? 'امتیاز ۱ تا ۵' : 'متنی',
        !q.active && 'غیرفعال',
        q.follow_ups.length > 0 && `${faDigits(q.follow_ups.length)} سوال تکمیلی`,
      ].filter(Boolean).join(' · ')),
      q.follow_ups.length > 0 && h('ol', {}, q.follow_ups.map((f) => h('li', {},
        f.text, f.max_score != null ? ` (فقط اگه امتیاز ${faDigits(f.max_score)} یا کمتر بود)` : ''))),
      h('div', { class: 'actions' },
        h('button', { onclick: () => editQuestion(q) }, 'ویرایش'),
        h('button', { class: 'danger', onclick: () => removeQuestion(q) }, 'حذف')))));
}

const NO_REMINDERS = 'این گوشی هنوز یادآوری رو روشن نکرده';

// Sends one reminder now to the user app on this same phone and browser (same origin, so its device id is readable here).
async function sendTestReminder(button, status) {
  let deviceId = null;
  try {
    deviceId = JSON.parse(localStorage.getItem('qotd.profile'))?.deviceId ?? null;
  } catch { /* storage blocked: treat as no profile */ }
  if (!deviceId) {
    status.textContent = NO_REMINDERS;
    return;
  }
  button.disabled = true;
  status.textContent = '';
  try {
    const { sent, failed } = await api('/api/admin/push/test', { method: 'POST', body: { device_id: deviceId } });
    if (sent === 0 && failed === 0) status.textContent = NO_REMINDERS;
    else status.textContent = `فرستاده شد: ${faDigits(sent)}${failed ? ` · ناموفق: ${faDigits(failed)}` : ''}`;
  } catch (err) {
    if (err.status === 401) showLogin('نشستت تموم شده، دوباره وارد شو.');
    else status.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

function removeQuestion(q) {
  if (!confirm('این سوال حذف بشه؟ جواب‌هایی که قبلاً ثبت شدن می‌مونن.')) return;
  guarded(async () => {
    const token = navigation;
    await api(`/api/admin/questions/${q.id}`, { method: 'DELETE' });
    if (token !== navigation) return;
    await showQuestions();
  });
}

function editQuestion(q) {
  navigation++;
  const draft = q
    ? { text: q.text, answer_type: q.answer_type, active: q.active, follow_ups: q.follow_ups.map(({ text, max_score }) => ({ text, max_score })) }
    : { text: '', answer_type: 'text', active: true, follow_ups: [] };
  const error = h('p', { class: 'error', role: 'alert' });

  const move = (i, delta) => {
    const [item] = draft.follow_ups.splice(i, 1);
    draft.follow_ups.splice(i + delta, 0, item);
    render(`fu-${i + delta}-${delta < 0 ? 'up' : 'down'}`);
  };

  const save = async (event) => {
    event.preventDefault();
    if (saveButton.disabled) return;
    saveButton.disabled = true;
    const token = navigation;
    try {
      await api(q ? `/api/admin/questions/${q.id}` : '/api/admin/questions', { method: q ? 'PUT' : 'POST', body: draft });
      if (token !== navigation) return;
      await showQuestions();
    } catch (err) {
      if (token !== navigation) return;
      saveButton.disabled = false;
      if (err.status === 401) showLogin('نشستت تموم شده، دوباره وارد شو.');
      else error.textContent = err.message;
    }
  };

  const saveButton = h('button', { class: 'primary', type: 'submit' }, 'ذخیره');

  const followUpEditor = (f, i) => h('div', { class: 'follow-edit' },
    h('textarea', {
      id: `fu-${i}-text`, rows: 2, maxlength: 500, required: true, 'aria-label': `سوال تکمیلی ${faDigits(i + 1)}`, value: f.text,
      oninput: (event) => { f.text = event.target.value; },
    }),
    draft.answer_type === 'scale' && h('select', {
      id: `fu-${i}-cond`,
      'aria-label': 'کی پرسیده بشه',
      onchange: (event) => { f.max_score = event.target.value ? Number(event.target.value) : null; },
    },
      h('option', { value: '', selected: f.max_score == null }, 'همیشه بپرس'),
      [1, 2, 3, 4].map((n) => h('option', { value: String(n), selected: f.max_score === n }, `فقط اگه امتیاز ${faDigits(n)} یا کمتر بود`))),
    h('div', { class: 'actions' },
      h('button', { id: `fu-${i}-up`, type: 'button', 'aria-label': 'بالاتر', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
      h('button', { id: `fu-${i}-down`, type: 'button', 'aria-label': 'پایین‌تر', disabled: i === draft.follow_ups.length - 1, onclick: () => move(i, 1) }, '↓'),
      h('button', {
        id: `fu-${i}-del`, type: 'button', class: 'danger',
        onclick: () => {
          draft.follow_ups.splice(i, 1);
          render(draft.follow_ups.length ? `fu-${Math.min(i, draft.follow_ups.length - 1)}-text` : 'add-fu');
        },
      }, 'حذف')));

  let firstRender = true;
  function render(focusId = document.activeElement?.id) {
    // Re-renders (type change, add/remove follow-up) must not steal focus; restore it by id when there is one.
    layout(h('form', { class: 'card', onsubmit: save },
      h('h2', { tabindex: '-1', 'data-focus': firstRender || null }, q ? 'ویرایش سوال' : 'سوال جدید'),
      h('label', { for: 'q-text' }, 'متن سوال'),
      h('textarea', { id: 'q-text', rows: 3, maxlength: 500, required: true, value: draft.text, oninput: (event) => { draft.text = event.target.value; } }),
      h('p', { class: 'hint' }, 'برای اسم پارتنر {پارتنر} و برای اسم خود کاربر {اسم} بنویس.'),
      h('label', { for: 'q-type' }, 'نوع جواب'),
      h('select', { id: 'q-type', onchange: (event) => { draft.answer_type = event.target.value; render(); } },
        h('option', { value: 'text', selected: draft.answer_type === 'text' }, 'متنی'),
        h('option', { value: 'scale', selected: draft.answer_type === 'scale' }, 'امتیاز ۱ تا ۵')),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: draft.active, onchange: (event) => { draft.active = event.target.checked; } }),
        'فعال (به کاربرها نشون داده بشه)'),
      h('h3', {}, 'سوال‌های تکمیلی'),
      draft.follow_ups.map(followUpEditor),
      h('button', { id: 'add-fu', type: 'button', onclick: () => { draft.follow_ups.push({ text: '', max_score: null }); render(`fu-${draft.follow_ups.length - 1}-text`); } }, '+ سوال تکمیلی'),
      error,
      h('div', { class: 'actions' },
        saveButton,
        h('button', { class: 'ghost', type: 'button', onclick: () => guarded(showQuestions) }, 'انصراف'))));
    if (!firstRender && focusId) {
      let el = document.getElementById(focusId);
      // A moved item at the list edge has a disabled arrow; fall back to its text field.
      if (el?.disabled) el = document.getElementById(focusId.replace(/-(up|down)$/, '-text'));
      el?.focus();
    }
    firstRender = false;
  }

  render();
}

async function showAnswers() {
  const token = navigation;
  const params = new URLSearchParams({ sort: answerFilter.sort });
  if (answerFilter.person) params.set('person', answerFilter.person);
  const { answers, people } = await api(`/api/admin/answers?${params}`);
  if (token !== navigation) return;
  layout(
    h('div', { class: 'filters' },
      h('label', { class: 'check' }, 'نفر',
        h('select', { onchange: (event) => { answerFilter.person = event.target.value; guarded(showAnswers); } },
          h('option', { value: '' }, 'همه'),
          people.map((p) => h('option', { value: p, selected: p === answerFilter.person }, p)))),
      h('button', {
        onclick: () => { answerFilter.sort = answerFilter.sort === 'desc' ? 'asc' : 'desc'; guarded(showAnswers); },
      }, answerFilter.sort === 'desc' ? 'جدیدترین اول ↓' : 'قدیمی‌ترین اول ↑')),
    h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, `${faDigits(answers.length)} جواب`),
    h('div', { class: 'answers-grid' }, answers.map((a) => h('article', { class: 'card answer' },
      h('p', { class: 'muted' }, h('strong', {}, a.user_name), ' دربارهٔ ', h('strong', {}, a.partner_name), ' · ',
        h('time', { datetime: a.created_at }, faDate(a.created_at))),
      h('h3', {}, a.question_text),
      h('p', {}, faDigits(a.answer)),
      a.follow_ups.map((f) => h('div', { class: 'follow' }, h('h4', {}, f.question), h('p', {}, f.answer)))))));
}

guarded(showQuestions);
