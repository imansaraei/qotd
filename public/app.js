import { h, icon, emblemSvg, api, faDigits, faDate, OfflineError } from './ui.js';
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

const SCALE_LABELS = {
  1: '۱ · دور و کم‌حوصله',
  2: '۲ · حضور اندک ولی ملموس',
  3: '۳ · معمولی و متوازن',
  4: '۴ · حضور گرم و آرامش‌بخش',
  5: '۵ · هماهنگی کامل و عمیق',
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

  const brandEl = h('div', { class: 'brand' },
    emblemSvg(30),
    h('h1', {}, 'دوام')
  );

  let dyadSelector = null;
  if (me?.consent && dyad) {
    if (hasMultipleDyads) {
      dyadSelector = h('select', {
        class: 'dyad-pill',
        'aria-label': 'انتخاب رابطه جاری',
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
        }, `رابطه با ${d.partner_name || 'پارتنر'} • متصل`))
      );
    } else {
      dyadSelector = h('div', { class: 'dyad-pill' },
        icon('diversity_1', { style: 'font-size: 16px; color: var(--primary-container);' }),
        h('span', {}, `رابطه با ${dyad.partner_name || 'پارتنر'} • متصل`)
      );
    }
  }

  const actionsEl = h('div', { class: 'header-actions' },
    h('div', {
      class: 'security-icon',
      title: 'رمزنگاری داده‌ها و حریم خصوصی امن — اطلاعات تو برای پارتنرت قابل رؤیت نیست.',
    }, icon('lock', { style: 'font-size: 18px;' })),
    me?.person?.display_name && h('div', { class: 'profile-badge' }, me.person.display_name.charAt(0))
  );

  return h('header', { class: 'bar-wrap' },
    h('div', { class: 'bar' },
      brandEl,
      dyadSelector,
      actionsEl
    )
  );
}

function bottomTabs() {
  if (!me?.consent || !currentDyad()) return null;

  const items = [
    { id: 'question', label: 'سوال امروز', icon: 'quiz' },
    { id: 'chat', label: 'همراه من', icon: 'chat_bubble' },
    { id: 'dashboard', label: 'پیشنهادها', icon: 'auto_awesome' },
    { id: 'vault', label: 'خلوت من', icon: 'inventory_2' },
  ];

  return h('nav', { class: 'tabs-bar', 'aria-label': 'ناوبری اصلی' },
    h('div', { class: 'tabs-inner' },
      items.map((item) => h('button', {
        type: 'button',
        class: `tab ${activeTab === item.id ? 'active' : ''}`,
        onclick: () => switchTab(item.id),
      },
        icon(item.icon),
        h('span', {}, item.label)
      ))
    )
  );
}

function screen(...children) {
  navigation++;
  root.replaceChildren(
    header(),
    h('main', { class: 'screen' }, ...children),
    bottomTabs()
  );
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
    placeholder: 'مثلاً REL-ABCD23',
    autocomplete: 'off',
    dir: 'ltr',
    style: 'text-align: center; font-size: 1.25rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase;',
  });
  const error = h('p', { class: 'error', role: 'alert' });
  const submitBtn = h('button', { class: 'primary', type: 'submit' }, icon('login'), 'ورود به دوام');

  screen(h('form', {
    class: 'card center',
    style: 'padding: 32px 20px; gap: 18px;',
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
    emblemSvg(72),
    h('h2', { tabindex: '-1', 'data-focus': true, style: 'margin: 0; font-size: 1.4rem;' }, 'دوام · Relationship OS'),
    h('p', { class: 'muted', style: 'margin: 0;' }, 'بستری امن برای گفت‌وگو، آرامش و رشد رابطه دونفره'),
    h('div', { style: 'width: 100%; text-align: start; margin-top: 10px;' },
      h('label', { for: 'invite-code' }, 'کد دعوت اختصاصی'),
      codeInput
    ),
    error,
    submitBtn
  ));
}

function showConsent() {
  view = { name: 'consent' };
  const researchCheck = h('input', { type: 'checkbox', id: 'research-access', checked: true });
  const error = h('p', { class: 'error', role: 'alert' });
  const submitBtn = h('button', { class: 'primary', type: 'submit' }, icon('verified'), 'موافقم و ورود به برنامه');

  screen(h('form', {
    class: 'card',
    style: 'gap: 16px;',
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
    h('div', { style: 'display: flex; align-items: center; gap: 10px;' },
      emblemSvg(44),
      h('div', {},
        h('h2', { tabindex: '-1', 'data-focus': true, style: 'margin: 0; font-size: 1.2rem;' }, `سلام ${me?.person?.display_name || ''}!`),
        h('span', { class: 'muted', style: 'font-size: 0.85rem;' }, 'اصول حریم خصوصی و امنیت داده‌های شما')
      )
    ),
    h('div', { class: 'card', style: 'background: var(--surface-container-low); gap: 12px; padding: 16px;' },
      h('div', { style: 'display: flex; gap: 10px; align-items: flex-start;' },
        icon('lock', { style: 'color: var(--primary-container); margin-top: 2px;' }),
        h('div', {},
          h('strong', {}, 'جداسازی و خلوت مطلق'),
          h('p', { class: 'muted', style: 'margin: 2px 0 0; font-size: 0.85rem;' }, 'جواب‌های روزانه و پیام‌های گفتگوی شما کاملاً خصوصی هستند و پارتنر شما هرگز دسترسی به آن‌ها ندارد.')
        )
      ),
      h('div', { style: 'display: flex; gap: 10px; align-items: flex-start;' },
        icon('smart_toy', { style: 'color: var(--sage); margin-top: 2px;' }),
        h('div', {},
          h('strong', {}, 'هوش مصنوعی محافظت‌شده'),
          h('p', { class: 'muted', style: 'margin: 2px 0 0; font-size: 0.85rem;' }, 'تحلیل‌گر رابطه پیشنهادهای دونفره را بدون فاش‌کردن اسرار فردی تدوین می‌کند (پردازش در لایه Gemini با store: false).')
        )
      )
    ),
    h('label', { class: 'check', for: 'research-access' },
      researchCheck,
      h('span', { style: 'font-size: 0.88rem;' }, 'اجازه می‌دهم تیم پژوهشی داده‌ها را با شناسه مستعار (مثلاً P-01) برای بهبود علمی ابزار تحلیل کند.')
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
  screen(h('p', { class: 'muted center', tabindex: '-1', 'data-focus': true }, 'در حال آوردن سوال…'));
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

  const moodBanner = h('div', { class: 'mood-banner' },
    h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
      h('span', { class: 'mood-dot' }),
      h('span', {}, 'آرامش روزمره · فضای تامل دونفره')
    ),
    h('div', { style: 'color: var(--primary-container); font-weight: 700; display: flex; align-items: center; gap: 4px;' },
      icon('spa', { style: 'font-size: 16px;' }),
      h('span', {}, 'امروز، روز توست')
    )
  );

  let inputEl;
  let feedbackEl = null;

  if (step.scale) {
    inputEl = h('div', { class: 'scale-wrap' },
      h('div', { class: 'scale', role: 'radiogroup', 'aria-label': 'مقیاس ۱ تا ۵' },
        [1, 2, 3, 4, 5].map((n) => {
          const selected = value() === String(n);
          return h('button', {
            type: 'button',
            class: `scale-btn ${selected ? 'selected' : ''}`,
            'aria-pressed': String(selected),
            onclick: () => {
              setValue(String(n));
              ask(state);
              document.querySelector('.scale .selected')?.focus();
            },
          }, faDigits(n));
        })
      ),
      value() && h('div', { class: 'scale-feedback' },
        icon('favorite', { style: 'font-size: 17px;' }),
        h('span', {}, SCALE_LABELS[value()] || `امتیاز: ${faDigits(value())}`)
      )
    );
  } else {
    inputEl = h('div', { style: 'display: flex; flex-direction: column; gap: 6px;' },
      h('textarea', {
        rows: 4,
        maxlength: 2000,
        placeholder: 'احساس یا تامل امروزت را اینجا بنویس…',
        'aria-label': 'پاسخ متنی',
        value: value(),
        oninput: (event) => setValue(event.target.value),
      })
    );
  }

  const next = h('button', {
    class: 'primary',
    style: 'width: 100%;',
    onclick: () => {
      if (!value().trim()) {
        error.textContent = 'اول به پرسش پاسخ بده 🙂';
        return;
      }
      if (isLast) submitAnswer(state, error);
      else ask({ ...state, step: state.step + 1 });
    },
  },
    icon(isLast ? 'lock_clock' : 'arrow_back'),
    h('span', {}, isLast ? 'ثبت پاسخ در صندوق خصوصی' : 'پرسش بعدی')
  );

  const privacyPledge = h('div', { class: 'privacy-pledge' },
    icon('verified_user'),
    h('p', {}, `پاسخ تو کاملاً محرمانه در خلوت خودت می‌ماند و بدون رضایت تو برای ${state.membership.partner_name} قابل مشاهده نیست.`)
  );

  const coachShortcut = h('div', {
    class: 'coach-shortcut',
    role: 'button',
    tabindex: '0',
    onclick: () => switchTab('chat'),
  },
    h('div', { style: 'display: flex; align-items: center; gap: 12px; min-width: 0;' },
      h('div', { class: 'shortcut-icon' }, icon('smart_toy')),
      h('div', { style: 'min-width: 0;' },
        h('strong', { style: 'display: block; font-size: 0.92rem;' }, 'همراه امن و خلوت گفتگو'),
        h('p', { class: 'muted', style: 'margin: 2px 0 0; font-size: 0.8rem;' }, 'می‌خوای آزادانه با همراه هوشمندت درد و دل کنی؟')
      )
    ),
    h('span', { class: 'badge', style: 'background: #ffffff; color: var(--primary-container); flex-shrink: 0;' },
      h('span', {}, 'گفتگو 💬')
    )
  );

  view = { name: 'question', state };
  screen(
    moodBanner,
    h('section', { class: 'card' },
      h('div', { class: 'row' },
        h('span', { class: 'category-badge' }, icon('volunteer_activism', { style: 'font-size: 16px;' }), 'قدردانی و حضور ذهن'),
        h('span', { class: 'time-tag' }, icon('schedule', { style: 'font-size: 15px;' }), 'پرسش روز')
      ),
      all.length > 1 && h('div', { class: 'dots', 'aria-hidden': 'true' }, all.map((_, i) => h('span', { class: i <= state.step ? 'on' : null }))),
      h('h1', { class: 'question', tabindex: '-1', 'data-focus': !!step.scale || null }, fill(step.text, names)),
      inputEl,
      error,
      next,
      state.step > 0 && h('button', { class: 'ghost', onclick: () => ask({ ...state, step: state.step - 1 }) }, icon('arrow_forward'), 'پرسش قبلی'),
      state.step === 0 && h('button', { class: 'ghost', onclick: showQuestion }, icon('refresh'), 'یک سوال دیگر'),
      privacyPledge
    ),
    coachShortcut
  );
  if (!step.scale) inputEl.querySelector('textarea')?.focus();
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
      error.replaceChildren(err.message, ' ', h('button', { class: 'primary', type: 'button', onclick: showQuestion }, 'یک سوال دیگر'));
    } else {
      error.textContent = err instanceof OfflineError ? 'اینترنت وصل نیست. جوابت پاک نشده، دوباره بزن.' : err.message;
    }
  }
}

function showDone() {
  view = { name: 'done' };
  screen(
    h('section', { class: 'card center', style: 'padding: 32px 20px; gap: 18px;' },
      emblemSvg(54),
      h('h2', { class: 'lead', tabindex: '-1', 'data-focus': true }, 'ممنون! جوابت در خلوتت ثبت شد 💛'),
      h('p', { class: 'muted', style: 'margin: 0;' }, 'پاسخ تو در صندوق امن ذخیره شد و در تحلیل‌های هفتگی استفاده می‌شود.'),
      h('div', { class: 'actions', style: 'width: 100%; justify-content: center;' },
        h('button', { class: 'primary', onclick: showQuestion }, icon('refresh'), 'یک سوال دیگر'),
        h('button', { onclick: () => switchTab('chat') }, icon('chat'), 'گفتگو با همراه من'),
        h('button', { class: 'ghost', onclick: () => switchTab('vault') }, icon('inventory_2'), 'مشاهده در خلوت من')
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
  screen(h('p', { class: 'muted center', tabindex: '-1', 'data-focus': true }, 'در حال باز کردن گفتگو…'));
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

  const coachHeader = h('div', { class: 'coach-header' },
    h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
      icon('spa', { style: 'color: var(--primary-container);' }),
      h('div', {},
        h('strong', { style: 'display: block; font-size: 0.92rem;' }, `همراه هوشمند رابطه با ${dyad.partner_name}`),
        h('span', { class: 'muted', style: 'font-size: 0.78rem;' }, 'فضای محرمانه • بدون دسترسی پارتنر')
      )
    ),
    h('span', { class: 'badge' }, icon('lock', { style: 'font-size: 14px;' }), 'امن')
  );

  const list = h('div', { class: 'chat-list', role: 'log', 'aria-live': 'polite' },
    messages.length === 0
      ? h('div', { class: 'card center', style: 'background: var(--surface-container-low); padding: 24px 16px;' },
          icon('spa', { style: 'font-size: 32px; color: var(--primary-container);' }),
          h('p', { class: 'lead', style: 'margin: 6px 0;' }, 'اینجا خلوت امن گفتگوی توئه'),
          h('p', { class: 'muted', style: 'margin: 0; font-size: 0.85rem;' }, `هر حس، دغدغه یا موضوعی درباره رابطه‌ات با ${dyad.partner_name} داری بنویس تا با هم بررسی کنیم.`)
        )
      : messages.map((m) => h('div', { class: `chat-bubble ${m.role === 'user' ? 'user' : 'coach'}` },
          h('p', { style: 'margin: 0;' }, m.content),
          h('div', { class: 'chat-meta' },
            m.created_at && h('time', { datetime: m.created_at }, faDate(m.created_at)),
            m.role === 'user'
              ? icon('done_all', { style: 'font-size: 14px; color: var(--primary-container);' })
              : h('span', {}, '• تحلیل همدلانه')
          )
        ))
  );

  const msgInput = h('textarea', {
    rows: 2,
    maxlength: 2000,
    placeholder: 'با همراه دوام گفتگو کن...',
    'aria-label': 'پیام به همراه من',
    'data-focus': true,
    style: 'border-radius: 20px; padding: 10px 14px;',
  });
  const error = h('p', { class: 'error', role: 'alert' });
  const sendBtn = h('button', { class: 'primary send-btn', type: 'submit', 'aria-label': 'ارسال پیام' },
    icon('send', { style: 'transform: rotate(180deg);' })
  );

  const promptChips = h('div', { class: 'prompt-chips' },
    [
      'یک ایده برای همراهی امشب ✨',
      'درباره گفت‌وگوی اخیرمون 💬',
      'چطور نیازم رو بدون دلخوری بگم؟ 🌿',
      'فقط می‌خواستم احساسم رو بنویسم 🔒',
    ].map((promptText) => h('button', {
      type: 'button',
      class: 'chip-btn',
      onclick: () => {
        msgInput.value = promptText;
        msgInput.focus();
      },
    }, promptText))
  );

  const sendForm = h('form', {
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
    h('div', { class: 'chat-input-row' },
      msgInput,
      sendBtn
    ),
    error
  );

  screen(
    coachHeader,
    list,
    promptChips,
    sendForm
  );
  list.scrollTop = list.scrollHeight;
}

// --- TAB 3: Dashboard («وضعیت و پیشنهادها») ---
async function showDashboard() {
  activeTab = 'dashboard';
  const dyad = currentDyad();
  if (!dyad) return routeAfterAuth();

  view = { name: 'loading' };
  screen(h('p', { class: 'muted center', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری وضعیت و پیشنهادها…'));
  const token = navigation;
  try {
    const { brief, shared_view } = await api(`/api/dashboard?dyad_id=${dyad.dyad_id}`);
    if (token !== navigation) return;
    view = { name: 'dashboard' };

    const briefContent = brief?.content;
    const sharedContent = shared_view?.content;

    const ambientBanner = h('div', { class: 'mood-banner' },
      h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
        icon('auto_awesome', { style: 'color: var(--primary-container);' }),
        h('strong', {}, 'بینش‌ها و پیشنهادهای هوشمند')
      ),
      h('span', { class: 'time-tag' }, icon('schedule'), 'تحلیل شبانه')
    );

    screen(
      ambientBanner,
      !briefContent && !sharedContent
        ? h('section', { class: 'card center', style: 'padding: 32px 20px;' },
            emblemSvg(56),
            h('h2', { tabindex: '-1', 'data-focus': true, style: 'margin: 10px 0 6px;' }, 'هنوز تحلیلی آماده نشده 🌱'),
            h('p', { class: 'muted', style: 'margin: 0; line-height: 1.6;' }, 'بعد از اینکه چند روز به سوال‌ها جواب بدی یا با همراهت گفتگو کنی، پیشنهادهای شخصی و نمای کلی رابطه اینجا نمایش داده می‌شن.')
          )
        : [
            h('section', { class: 'card' },
              h('div', { class: 'row' },
                h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
                  icon('spa', { style: 'color: var(--primary-container);' }),
                  h('h2', { tabindex: '-1', 'data-focus': true, style: 'margin: 0; font-size: 1.15rem;' }, 'پیشنهادهای فردی برای تو')
                ),
                h('span', { class: 'badge' }, 'اختصاصی شما')
              ),
              briefContent
                ? [
                    h('p', { class: 'lead', style: 'border-inline-start: 3px solid var(--primary-container); padding-inline-start: 12px;' }, briefContent.status_note),
                    briefContent.focus_areas?.length > 0 && h('div', { style: 'margin-top: 6px;' },
                      h('span', { class: 'muted', style: 'font-size: 0.82rem;' }, 'حوزه‌های نیازمند توجه:'),
                      h('div', { class: 'focus-tags' },
                        briefContent.focus_areas.map((tag) => h('span', { class: 'focus-tag' }, icon('favorite', { style: 'font-size: 15px; color: var(--primary-container);' }), tag))
                      )
                    ),
                    briefContent.suggested_actions?.length > 0 && h('div', { style: 'margin-top: 10px; display: flex; flex-direction: column; gap: 8px;' },
                      h('span', { class: 'muted', style: 'font-size: 0.82rem;' }, 'اقدامات پیشنهادی کوچک امروز:'),
                      briefContent.suggested_actions.map((act) => h('div', { class: 'action-card' },
                        h('div', { class: 'action-icon' }, icon('offline_bolt')),
                        h('div', { style: 'flex: 1;' },
                          h('p', { style: 'margin: 0; font-weight: 600; font-size: 0.92rem;' }, act)
                        )
                      ))
                    ),
                  ]
                : h('p', { class: 'muted' }, 'پیشنهاد شخصی جدیدی برای امروز ثبت نشده.')
            ),
            h('section', { class: 'card' },
              h('div', { class: 'row' },
                h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
                  icon('diversity_1', { style: 'color: var(--sage);' }),
                  h('h2', { style: 'margin: 0; font-size: 1.15rem;' }, `نمای کلی رابطه با ${dyad.partner_name}`)
                ),
                h('span', { class: 'badge', style: 'background: var(--sage-soft); color: var(--sage);' }, 'فضای مشترک')
              ),
              sharedContent
                ? [
                    h('p', { class: 'lead' }, sharedContent.pulse_summary),
                    h('div', { class: 'climate-bar' }, h('div', { class: 'climate-fill', style: 'width: 80%;' })),
                    h('div', { class: 'row', style: 'font-size: 0.78rem; color: var(--muted);' },
                      h('span', {}, 'تعادل و پایداری مثبت'),
                      h('span', {}, 'اصطکاک کنترل‌شده')
                    ),
                    sharedContent.broad_trends?.length > 0 && h('div', { style: 'margin-top: 10px;' },
                      h('strong', { style: 'font-size: 0.9rem;' }, 'روندهای کلی رابطه:'),
                      h('ul', { style: 'margin: 6px 0 0; padding-inline-start: 18px; line-height: 1.7;' },
                        sharedContent.broad_trends.map((item) => h('li', {}, item))
                      )
                    ),
                    sharedContent.shared_goals?.length > 0 && h('div', { style: 'margin-top: 10px;' },
                      h('strong', { style: 'font-size: 0.9rem;' }, 'اهداف مشترک:'),
                      h('ul', { style: 'margin: 6px 0 0; padding-inline-start: 18px; line-height: 1.7;' },
                        sharedContent.shared_goals.map((item) => h('li', {}, item))
                      )
                    ),
                    sharedContent.joint_suggestions?.length > 0 && h('div', { style: 'margin-top: 10px;' },
                      h('strong', { style: 'font-size: 0.9rem;' }, 'پیشنهادهای دونفره:'),
                      h('ul', { style: 'margin: 6px 0 0; padding-inline-start: 18px; line-height: 1.7;' },
                        sharedContent.joint_suggestions.map((item) => h('li', {}, item))
                      )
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
  screen(h('p', { class: 'muted center', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری خلوت تو…'));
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

    const vaultHero = h('section', { class: 'card', style: 'background: var(--surface-container); gap: 10px;' },
      h('div', { class: 'row' },
        h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
          icon('inventory_2', { style: 'color: var(--primary-container); font-size: 24px;' }),
          h('h2', { tabindex: '-1', 'data-focus': true, style: 'margin: 0; font-size: 1.2rem;' }, 'صندوق پاسخ‌ها و تاملات گذشته')
        ),
        h('span', { class: 'badge' }, `${faDigits(entries.length)} ثبت شده`)
      ),
      h('p', { class: 'muted', style: 'margin: 0; font-size: 0.85rem;' }, 'فقط برای چشمان تو؛ غیرقابل مشاهده توسط پارتنر یا دیگران')
    );

    screen(
      vaultHero,
      h('section', { class: 'card' },
        h('div', { class: 'row' },
          h('h3', { style: 'margin: 0; font-size: 1.05rem;' }, 'تنظیمات و حریم پژوهشی ⚙︎'),
          h('button', { class: 'ghost danger', onclick: logout }, icon('logout'), 'خروج از حساب')
        ),
        h('p', { class: 'muted', style: 'margin: 0;' }, `حساب: ${me.person.display_name} (${me.person.invite_code}) · رضایت پژوهشی: ${me.consent?.research_access ? 'فعال' : 'غیرفعال'}`),
        h('label', { for: 'default-sensitivity' }, 'سطح حساسیت پیش‌فرض ثبت‌ها'),
        sensitivitySelect
      ),
      reminderSettings(),
      h('div', { class: 'row', style: 'margin-top: 8px;' },
        h('h3', { style: 'margin: 0; font-size: 1.1rem;' }, `نوشته‌های من (${faDigits(entries.length)})`),
        h('span', { class: 'muted', style: 'font-size: 0.82rem;' }, 'به ترتیب جدیدترین')
      ),
      entries.length === 0
        ? h('p', { class: 'muted center' }, 'هنوز جوابی یا یادداشتی ثبت نکردی.')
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
        h('span', { class: 'category-badge' }, icon('quiz', { style: 'font-size: 15px;' }), 'سوال روز'),
        h('time', { datetime: entry.created_at, class: 'time-tag' }, icon('schedule', { style: 'font-size: 14px;' }), faDate(entry.created_at))
      ),
      h('h3', { style: 'margin: 0; font-size: 1.05rem;' }, parsed.question_text),
      h('div', { class: 'scale-feedback', style: 'justify-content: flex-start;' },
        icon('favorite', { style: 'font-size: 16px;' }),
        h('span', {}, SCALE_LABELS[parsed.answer] || `پاسخ: ${faDigits(parsed.answer)}`)
      ),
      (parsed.follow_ups || []).map((f) => h('div', { class: 'follow' },
        h('h4', { style: 'margin: 0;' }, f.question),
        h('p', { style: 'margin: 4px 0 0;' }, f.answer)
      ))
    );
  }
  return h('article', { class: 'card answer' },
    h('div', { class: 'row' },
      h('span', { class: 'badge' }, icon('chat', { style: 'font-size: 15px;' }), 'گفتگو با همراه'),
      h('time', { datetime: entry.created_at, class: 'time-tag' }, icon('schedule', { style: 'font-size: 14px;' }), faDate(entry.created_at))
    ),
    h('p', { style: 'margin: 0; line-height: 1.65;' }, entry.content)
  );
}

const INSTALL_HINT = 'برای دریافت یادآوری، اول برنامه رو به صفحه اصلی گوشی اضافه کن.';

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
  }, 'آره، بفرست');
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
    hint.textContent = 'اجازه‌ی اعلان رو از تنظیمات گوشی بده.';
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
    h('div', { class: 'reminder-row' },
      h('div', { class: 'reminder-info' },
        icon('notifications', { style: 'color: var(--primary); font-size: 22px;' }),
        h('label', { for: 'reminders', style: 'font-weight: 600; cursor: pointer; user-select: none;' }, 'یادآوری روزانه (۱۰ صبح و ۱۰ شب)')
      ),
      toggle
    ),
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
  screen(h('p', { class: 'muted center', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری…'));
  try {
    me = await api('/api/me');
    routeAfterAuth();
  } catch (err) {
    if (err.status === 401) {
      showInviteLogin();
      return;
    }
    showError(err, boot);
  }
}

boot();
