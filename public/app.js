import { h, api, faDigits, faDate, OfflineError } from './ui.js';
import { fill, visibleFollowUps } from './shared/questions.js';
import { reminderSupport, notificationPermission, isSubscribed, enableReminders, disableReminders, refreshSubscription } from './reminders.js';

const root = document.getElementById('app');
const TOKEN_KEY = 'qotd.token';
const ACTIVE_DYAD_KEY = 'qotd.activeDyadId';
const SENSITIVITY_KEY = 'qotd.sensitivityLabel';
const LAST_QUESTION_KEY = 'qotd.lastQuestion';
const REMINDER_ASKED_KEY = 'qotd.reminderAsked';
const RESUME_AFTER_MS = 60 * 1000;

const DYAD_LABELS = {
  couple: 'عاشقانه / زوج',
  manager_employee: 'مدیر و همکار',
  colleagues: 'همکار',
  friends: 'دوستانه',
};

const SENSITIVITY_LABELS = {
  normal: 'عادی',
  sensitive: 'حساس',
  high: 'خیلی خصوصی',
};

const storage = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep going in memory */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  },
};

let me = null; // { person, dyads, consent }
let activeDyadId = storage.get(ACTIVE_DYAD_KEY);
let activeTab = 'question'; // 'question' | 'chat' | 'dashboard' | 'vault'
let navigation = 0;
let submitting = false;
let view = { name: 'loading' };
let chatSessionId = null;

function currentDyad() {
  if (!me?.dyads?.length) return null;
  return me.dyads.find((d) => d.dyad_id === Number(activeDyadId)) || me.dyads[0];
}

function getDeviceId() {
  return me?.person?.person_id ? `person-${me.person.person_id}` : null;
}

function defaultSensitivity() {
  return storage.get(SENSITIVITY_KEY) || 'normal';
}

function header() {
  const dyad = currentDyad();
  const hasMultipleDyads = me?.dyads?.length > 1;

  return h('header', { class: 'bar-wrap' },
    h('div', { class: 'bar' },
      h('h1', {}, 'همراه رابطه'),
      me && me.consent && dyad && (
        hasMultipleDyads
          ? h('select', {
              class: 'dyad-pill',
              'aria-label': 'انتخاب رابطه',
              onchange: (e) => {
                activeDyadId = Number(e.target.value);
                storage.set(ACTIVE_DYAD_KEY, activeDyadId);
                chatSessionId = null;
                switchTab(activeTab);
              },
            },
            me.dyads.map((d) => h('option', {
              value: d.dyad_id,
              selected: d.dyad_id === dyad.dyad_id ? true : null,
            }, `${d.partner_name || 'بدون نام'} (${DYAD_LABELS[d.dyad_type] || d.dyad_type})`)))
          : h('span', { class: 'dyad-badge' }, `${dyad.partner_name} · ${DYAD_LABELS[dyad.dyad_type] || dyad.dyad_type}`)
      )
    ),
    me && me.consent && dyad && h('nav', { class: 'tabs-bar', 'aria-label': 'بخش‌های برنامه' },
      [
        { id: 'question', label: 'سوال امروز' },
        { id: 'chat', label: 'همراه من' },
        { id: 'dashboard', label: 'وضعیت و پیشنهادها' },
        { id: 'vault', label: 'خلوت من' },
      ].map((t) => h('button', {
        type: 'button',
        class: `tab ${activeTab === t.id ? 'active' : ''}`,
        onclick: () => switchTab(t.id),
      }, t.label))
    )
  );
}

function screen(...children) {
  navigation++;
  root.replaceChildren(header(), h('main', { class: 'screen' }, ...children));
  document.querySelector('[data-focus]')?.focus();
}

function showError(err, retry) {
  view = { name: 'error' };
  screen(h('div', { class: 'card' },
    h('p', { tabindex: '-1', 'data-focus': true }, err instanceof OfflineError ? 'اینترنت وصل نیست. وقتی وصل شدی دوباره امتحان کن.' : err.message),
    h('button', { class: 'primary', onclick: retry }, 'دوباره')));
}

function switchTab(tab) {
  activeTab = tab;
  if (tab === 'question') showQuestion();
  else if (tab === 'chat') showChat();
  else if (tab === 'dashboard') showDashboard();
  else if (tab === 'vault') showVault();
}

function showInviteLogin() {
  me = null;
  view = { name: 'login' };
  const codeInput = h('input', {
    id: 'invite-code',
    required: true,
    maxlength: 32,
    placeholder: 'مثلا ABCD-2345',
    autocomplete: 'off',
    dir: 'ltr',
  });
  const error = h('p', { class: 'error', role: 'alert' });
  const submitBtn = h('button', { class: 'primary', type: 'submit' }, 'ورود به برنامه');

  screen(h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      const invite_code = codeInput.value.trim();
      if (!invite_code) {
        error.textContent = 'کد دعوت رو وارد کن.';
        return;
      }
      submitBtn.disabled = true;
      error.textContent = '';
      try {
        const res = await api('/api/auth/invite', { method: 'POST', body: { invite_code } });
        if (res.token) storage.set(TOKEN_KEY, res.token);
        me = res.profile;
        if (me.dyads?.length) {
          activeDyadId = me.dyads[0].dyad_id;
          storage.set(ACTIVE_DYAD_KEY, activeDyadId);
        }
        routeAfterAuth();
      } catch (err) {
        error.textContent = err.message;
        submitBtn.disabled = false;
      }
    },
  },
    h('p', { class: 'lead', tabindex: '-1', 'data-focus': true }, 'خوش اومدی! برای ورود کد دعوتت رو بنویس:'),
    h('label', { for: 'invite-code' }, 'کد دعوت اختصاصی'),
    codeInput,
    error,
    submitBtn
  ));
}

function showConsent() {
  view = { name: 'consent' };
  const researchCheck = h('input', { type: 'checkbox', id: 'research-access', checked: true });
  const error = h('p', { class: 'error', role: 'alert' });
  const submitBtn = h('button', { class: 'primary', type: 'submit' }, 'موافقم و ادامه');

  screen(h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      submitBtn.disabled = true;
      error.textContent = '';
      try {
        await api('/api/me/consent', {
          method: 'POST',
          body: { research_access: researchCheck.checked, consent_version: 'v1' },
        });
        me = await api('/api/me');
        routeAfterAuth();
      } catch (err) {
        error.textContent = err.message;
        submitBtn.disabled = false;
      }
    },
  },
    h('h2', { tabindex: '-1', 'data-focus': true }, `سلام ${me?.person?.display_name || ''}! حریم خصوصی و رضایت‌نامه`),
    h('ul', { class: 'consent-list' },
      h('li', {}, 'جواب‌های روزانه و گفتگوهای تو در «خلوت من» کاملاً خصوصی هستن و طرف مقابلت هیچ‌وقت به متن اون‌ها دسترسی نداره.'),
      h('li', {}, 'همراه هوشمند و تحلیل‌گر رابطه بدون فاش کردن رازها یا جملات مستقیم تو، به بهبود رابطه‌تون کمک می‌کنن.'),
      h('li', {}, 'پردازش هوش مصنوعی با نسخه رایگان Google Gemini انجام می‌شه که تابع قوانین پردازش داده گوگل هست.')
    ),
    h('label', { class: 'check', for: 'research-access' },
      researchCheck,
      'اجازه می‌دم تیم پژوهشی با شناسه ناشناس (مثل P-01) نوشته‌ها رو برای بهبود علمی برنامه بررسی کنه.'
    ),
    error,
    submitBtn
  ));
}

function routeAfterAuth() {
  if (!me) {
    showInviteLogin();
    return;
  }
  const deviceId = getDeviceId();
  if (deviceId) {
    try { localStorage.setItem('qotd.deviceId', deviceId); } catch { /* ignore */ }
    refreshSubscription(deviceId).catch(() => {});
  }
  if (!me.consent) {
    showConsent();
    return;
  }
  if (!me.dyads?.length) {
    view = { name: 'no-dyad' };
    screen(h('section', { class: 'card center' },
      h('p', { class: 'lead', tabindex: '-1', 'data-focus': true }, 'حساب تو ساخته شده اما هنوز به رابطه‌ای وصل نشدی. از ادمین بخواه رابطه‌ات رو فعال کنه.'),
      h('button', { class: 'ghost', onclick: logout }, 'خروج از حساب')
    ));
    return;
  }
  if (!currentDyad()) {
    activeDyadId = me.dyads[0].dyad_id;
    storage.set(ACTIVE_DYAD_KEY, activeDyadId);
  }
  activeTab = 'question';
  showQuestion();
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  storage.remove(TOKEN_KEY);
  storage.remove(ACTIVE_DYAD_KEY);
  me = null;
  chatSessionId = null;
  showInviteLogin();
}

// --- TAB 1: Daily Question («سوال امروز») ---
async function showQuestion() {
  activeTab = 'question';
  const dyad = currentDyad();
  if (!dyad) return routeAfterAuth();

  view = { name: 'loading' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال آوردن سوال…'));
  const token = navigation;
  try {
    const last = storage.get(LAST_QUESTION_KEY);
    const qs = new URLSearchParams({ dyad_id: String(dyad.dyad_id) });
    if (last) qs.set('exclude', String(last));
    const { question, membership } = await api(`/api/me/question?${qs}`);
    if (token !== navigation) return;
    storage.set(LAST_QUESTION_KEY, question.id);
    ask({ question, membership, step: 0, main: '', followUps: {}, sensitivity: defaultSensitivity() });
  } catch (err) {
    if (token !== navigation) return;
    if (err.status === 401) return showInviteLogin();
    if (err.status === 403) return showConsent();
    showError(err, showQuestion);
  }
}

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
  const names = { name: state.membership.user_name, partner: state.membership.partner_name };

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
      if (isLast) submitAnswer(state, error);
      else ask({ ...state, step: state.step + 1 });
    },
  }, isLast ? 'ثبت' : 'بعدی');

  view = { name: 'question', state };
  screen(
    h('section', { class: 'card' },
      all.length > 1 && h('div', { class: 'dots', 'aria-hidden': 'true' }, all.map((_, i) => h('span', { class: i <= state.step ? 'on' : null }))),
      h('p', { class: 'question', tabindex: '-1', 'data-focus': !!step.scale || null }, fill(step.text, names)),
      input,
      error,
      h('div', { class: 'actions' },
        next,
        state.step > 0 && h('button', { class: 'ghost', onclick: () => ask({ ...state, step: state.step - 1 }) }, 'قبلی'),
        state.step === 0 && h('button', { class: 'ghost', onclick: showQuestion }, 'یه سوال دیگه')
      )
    ),
    h('button', {
      type: 'button',
      class: 'card coach-cta',
      onclick: () => switchTab('chat'),
    }, 'می‌خوای آزادانه با همراه هوشمندت درد و دل کنی؟ گفتگو رو باز کن 💬')
  );
  if (!step.scale) input.focus();
}

function setBusy(busy) {
  submitting = busy;
  for (const button of root.querySelectorAll('button')) button.disabled = busy;
}

async function submitAnswer(state, error) {
  setBusy(true);
  const token = navigation;
  try {
    await api('/api/me/answers', {
      method: 'POST',
      body: {
        dyad_id: state.membership.dyad_id,
        question_id: state.question.id,
        answer: state.main.trim(),
        follow_ups: steps(state).slice(1).map((s) => ({ id: s.id, answer: (state.followUps[s.id] ?? '').trim() })),
        sensitivity_label: state.sensitivity || defaultSensitivity(),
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
  screen(
    h('section', { class: 'card center' },
      h('p', { class: 'question', tabindex: '-1', 'data-focus': true }, 'ممنون! جوابت در خلوتت ثبت شد 💛'),
      h('div', { class: 'actions' },
        h('button', { class: 'primary', onclick: showQuestion }, 'یه سوال دیگه'),
        h('button', { onclick: () => switchTab('chat') }, 'گفتگو با همراه من 💬'),
        h('button', { class: 'ghost', onclick: () => switchTab('vault') }, 'خلوت من')
      )
    ),
    reminderCard()
  );
}

// --- TAB 2: Coach Chat («همراه من») ---
async function showChat() {
  activeTab = 'chat';
  const dyad = currentDyad();
  if (!dyad) return routeAfterAuth();

  view = { name: 'loading' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال باز کردن گفتگو…'));
  const token = navigation;
  try {
    const qs = new URLSearchParams({ dyad_id: String(dyad.dyad_id) });
    if (chatSessionId) qs.set('session_id', String(chatSessionId));
    const data = await api(`/api/chat/messages?${qs}`);
    if (token !== navigation) return;
    chatSessionId = data.session_id;
    renderChat(dyad, data.messages || []);
  } catch (err) {
    if (token !== navigation) return;
    showError(err, showChat);
  }
}

function renderChat(dyad, messages) {
  view = { name: 'chat' };
  const list = h('div', { class: 'chat-list', role: 'log', 'aria-live': 'polite' },
    messages.length === 0
      ? h('p', { class: 'muted center' }, `اینجا فضای امن توئه. هر حسی یا موضوعی درباره رابطه‌ات با ${dyad.partner_name} داری بنویس تا با هم مرور کنیم.`)
      : messages.map((m) => h('div', { class: `chat-bubble ${m.role === 'user' ? 'user' : 'coach'}` },
          h('p', {}, m.content),
          m.created_at && h('time', { datetime: m.created_at }, faDate(m.created_at))
        ))
  );

  const msgInput = h('textarea', {
    rows: 3,
    maxlength: 2000,
    placeholder: 'پیامت رو برای همراه هوشمندت بنویس…',
    'aria-label': 'پیام به همراه من',
    'data-focus': true,
  });
  const error = h('p', { class: 'error', role: 'alert' });
  const sendBtn = h('button', { class: 'primary', type: 'submit' }, 'ارسال پیام');

  screen(
    h('section', { class: 'card chat-card' },
      h('div', { class: 'row' },
        h('h2', {}, `همراه من (رابطه با ${dyad.partner_name})`),
        h('span', { class: 'muted' }, 'کاملاً محرمانه 🔒')
      ),
      list,
      h('form', {
        class: 'chat-form',
        onsubmit: async (e) => {
          e.preventDefault();
          const text = msgInput.value.trim();
          if (!text) return;
          sendBtn.disabled = true;
          msgInput.disabled = true;
          error.textContent = '';
          const nextMessages = [...messages, { role: 'user', content: text, created_at: new Date().toISOString() }];
          try {
            const res = await api('/api/chat/messages', {
              method: 'POST',
              body: {
                dyad_id: dyad.dyad_id,
                session_id: chatSessionId,
                message: text,
                sensitivity_label: defaultSensitivity(),
              },
            });
            chatSessionId = res.session_id;
            nextMessages.push({ role: 'coach', content: res.reply, created_at: new Date().toISOString() });
            renderChat(dyad, nextMessages);
          } catch (err) {
            error.textContent = err.message;
            sendBtn.disabled = false;
            msgInput.disabled = false;
          }
        },
      },
        msgInput,
        error,
        h('div', { class: 'actions' }, sendBtn)
      )
    )
  );
  list.scrollTop = list.scrollHeight;
}

// --- TAB 3: Dashboard («وضعیت و پیشنهادها») ---
async function showDashboard() {
  activeTab = 'dashboard';
  const dyad = currentDyad();
  if (!dyad) return routeAfterAuth();

  view = { name: 'loading' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری وضعیت و پیشنهادها…'));
  const token = navigation;
  try {
    const { brief, shared_view } = await api(`/api/dashboard?dyad_id=${dyad.dyad_id}`);
    if (token !== navigation) return;
    view = { name: 'dashboard' };

    const briefContent = brief?.content;
    const sharedContent = shared_view?.content;

    screen(
      !briefContent && !sharedContent
        ? h('section', { class: 'card center' },
            h('h2', { tabindex: '-1', 'data-focus': true }, 'هنوز تحلیلی آماده نشده 🌱'),
            h('p', { class: 'muted' }, 'بعد از اینکه چند روز به سوال‌ها جواب بدی یا با همراهت گفتگو کنی، پیشنهادهای شخصی و نمای کلی رابطه اینجا نمایش داده می‌شن.')
          )
        : [
            h('section', { class: 'card' },
              h('h2', { tabindex: '-1', 'data-focus': true }, 'پیشنهادهای شخصی برای تو'),
              briefContent
                ? [
                    h('p', { class: 'lead' }, briefContent.status_note),
                    briefContent.focus_areas?.length > 0 && h('div', {},
                      h('h3', {}, 'نقاط تمرکز'),
                      h('ul', {}, briefContent.focus_areas.map((item) => h('li', {}, item)))
                    ),
                    briefContent.suggested_actions?.length > 0 && h('div', {},
                      h('h3', {}, 'قدم‌های پیشنهادی کوچک'),
                      h('ul', {}, briefContent.suggested_actions.map((item) => h('li', {}, item)))
                    ),
                  ]
                : h('p', { class: 'muted' }, 'پیشنهاد شخصی جدیدی برای امروز ثبت نشده.')
            ),
            h('section', { class: 'card' },
              h('h2', {}, `نمای کلی رابطه با ${dyad.partner_name}`),
              sharedContent
                ? [
                    h('p', { class: 'lead' }, sharedContent.pulse_summary),
                    sharedContent.broad_trends?.length > 0 && h('div', {},
                      h('h3', {}, 'روندهای کلی'),
                      h('ul', {}, sharedContent.broad_trends.map((item) => h('li', {}, item)))
                    ),
                    sharedContent.shared_goals?.length > 0 && h('div', {},
                      h('h3', {}, 'اهداف مشترک'),
                      h('ul', {}, sharedContent.shared_goals.map((item) => h('li', {}, item)))
                    ),
                    sharedContent.joint_suggestions?.length > 0 && h('div', {},
                      h('h3', {}, 'پیشنهادهای دونفره'),
                      h('ul', {}, sharedContent.joint_suggestions.map((item) => h('li', {}, item)))
                    ),
                  ]
                : h('p', { class: 'muted' }, 'نمای کلی مشترک هنوز آماده نشده.')
            ),
          ]
    );
  } catch (err) {
    if (token !== navigation) return;
    showError(err, showDashboard);
  }
}

// --- TAB 4: Private Vault & Settings («خلوت من») ---
async function showVault() {
  activeTab = 'vault';
  const dyad = currentDyad();
  if (!dyad) return routeAfterAuth();

  view = { name: 'loading' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری خلوت تو…'));
  const token = navigation;
  try {
    const { entries } = await api(`/api/me/vault?dyad_id=${dyad.dyad_id}`);
    if (token !== navigation) return;
    view = { name: 'vault' };

    const sensitivitySelect = h('select', {
      id: 'default-sensitivity',
      onchange: (e) => storage.set(SENSITIVITY_KEY, e.target.value),
    },
      Object.entries(SENSITIVITY_LABELS).map(([val, label]) =>
        h('option', { value: val, selected: defaultSensitivity() === val ? true : null }, label)
      )
    );

    screen(
      h('section', { class: 'card' },
        h('div', { class: 'row' },
          h('h2', { tabindex: '-1', 'data-focus': true }, 'تنظیمات و حریم خصوصی ⚙︎'),
          h('button', { class: 'ghost danger', onclick: logout }, 'خروج از حساب')
        ),
        h('p', { class: 'muted' }, `حساب کاربری: ${me.person.display_name} (${me.person.invite_code}) · رضایت‌نامه پژوهشی: ${me.consent?.research_access ? 'فعال' : 'غیرفعال'}`),
        h('label', { for: 'default-sensitivity' }, 'سطح حساسیت پیش‌فرض نوشته‌ها'),
        sensitivitySelect
      ),
      reminderSettings(),
      h('h2', {}, `نوشته‌های خصوصی من (${entries.length ? faDigits(entries.length) : '۰'})`),
      entries.length === 0
        ? h('p', { class: 'muted' }, 'هنوز جوابی یا یادداشتی ثبت نکردی.')
        : entries.map(renderVaultEntry)
    );
  } catch (err) {
    if (token !== navigation) return;
    showError(err, showVault);
  }
}

function renderVaultEntry(entry) {
  if (entry.source === 'daily_answer') {
    let parsed = {};
    try { parsed = JSON.parse(entry.content); } catch { parsed = { question_text: 'سوال روز', answer: entry.content, follow_ups: [] }; }
    return h('article', { class: 'card answer' },
      h('div', { class: 'row' },
        h('span', { class: 'badge' }, 'سوال روز'),
        h('time', { datetime: entry.created_at }, faDate(entry.created_at))
      ),
      h('h3', {}, parsed.question_text),
      h('p', {}, faDigits(parsed.answer)),
      (parsed.follow_ups || []).map((f) => h('div', { class: 'follow' }, h('h4', {}, f.question), h('p', {}, f.answer)))
    );
  }
  return h('article', { class: 'card answer' },
    h('div', { class: 'row' },
      h('span', { class: 'badge' }, 'گفتگو با همراه'),
      h('time', { datetime: entry.created_at }, faDate(entry.created_at))
    ),
    h('p', {}, entry.content)
  );
}

const INSTALL_HINT = 'برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن';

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
        await enableReminders(getDeviceId());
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
      if (on) await enableReminders(getDeviceId());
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

function hasDraft(state) {
  return state.main.trim() !== '' || Object.values(state.followUps).some((answer) => answer.trim() !== '');
}

function mayReplaceOnResume() {
  if (!me?.consent || submitting) return false;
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
    .then(() => (me ? refreshSubscription(getDeviceId()) : null))
    .catch(() => {});
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'new-question' && me?.consent && !submitting) showQuestion();
  });
}

async function boot() {
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری…'));
  try {
    me = await api('/api/me');
    routeAfterAuth();
  } catch {
    showInviteLogin();
  }
}

boot();

if (new URLSearchParams(location.search).has('new')) history.replaceState(null, '', '/');
