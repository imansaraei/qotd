import { h, icon, emblemSvg, api, faDigits, faDate } from './ui.js';

const root = document.getElementById('admin');
let tab = 'overview';
let navigation = 0;
let selectedDyadId = null;
let currentAdmin = null;
let allAdminUsers = [];

const DYAD_TYPE_LABELS = {
  all: 'همه روابط',
  couple: 'زوج',
  manager_employee: 'مدیر و کارمند',
  colleagues: 'همکار',
  friends: 'دوست',
};

const SPECIFIC_DYAD_TYPES = [
  ['couple', 'زوج'],
  ['manager_employee', 'مدیر و کارمند'],
  ['colleagues', 'همکار'],
  ['friends', 'دوست'],
];

const HEALTH_LABELS = {
  thriving: 'پویا و شکوفا',
  steady: 'پایدار',
  strained: 'پرتنش',
  fragile: 'شکننده',
};

const GATE_LABELS = {
  passed: 'تایید شده (passed)',
  rewritten: 'بازنویسی شده (rewritten)',
  blocked: 'مسدود شده (blocked)',
};

function layout(...children) {
  const tabButton = (name, label, iconName, show) => h('button', {
    class: tab === name ? 'tab active' : 'tab',
    onclick: () => { tab = name; guarded(show); },
  }, icon(iconName, { style: 'font-size: 18px;' }), h('span', {}, label));

  root.replaceChildren(
    h('header', { class: 'bar wide' },
      h('div', { class: 'brand' },
        emblemSvg(30),
        h('h1', { style: 'font-size: 1.15rem;' }, 'دوام · پنل مدیریت و پژوهش')
      ),
      h('nav', { style: 'display: flex; gap: 6px; flex-wrap: wrap; align-items: center;' },
        tabButton('overview', 'افراد و زوج‌ها', 'group', showOverview),
        tabButton('questions', 'سوال‌ها', 'quiz', showQuestions),
        tabButton('models', 'تحلیل‌گر و مدل‌ها', 'insights', showModels),
        tabButton('vault', 'صندوق پژوهشی', 'inventory_2', showVault),
        tabButton('gate', 'دروازه امنیت', 'security', showGateLogs),
        h('div', { class: 'dyad-pill', style: 'max-width: none; background: var(--surface-container-high);' },
          icon('account_circle', { style: 'font-size: 16px;' }),
          h('span', {}, currentAdmin?.display_name || 'ادمین')
        ),
        h('button', {
          class: 'ghost',
          style: 'min-height: 36px; padding: 4px 8px; font-size: 0.8rem;',
          title: 'تغییر رمز عبور',
          onclick: () => showChangePassword(false),
        }, icon('key', { style: 'font-size: 15px;' }), 'تغییر رمز'),
        h('a', { href: '/', class: 'dyad-pill', style: 'text-decoration: none;' }, icon('arrow_forward', { style: 'font-size: 16px;' }), 'برنامه کاربر'),
        h('button', { class: 'ghost danger', style: 'min-height: 36px; padding: 4px 10px;', onclick: logout }, icon('logout', { style: 'font-size: 16px;' }), 'خروج'))),
    h('main', { class: 'screen wide' }, ...children));
  document.querySelector('[data-focus]')?.focus();
}

async function guarded(load) {
  const token = ++navigation;
  try {
    if (!currentAdmin) {
      try {
        const meRes = await api('/api/admin/me');
        currentAdmin = meRes.admin;
      } catch {
        // Will throw below if 401
      }
    }
    if (currentAdmin?.must_change_password) {
      showChangePassword(true);
      return;
    }
    await load();
  } catch (err) {
    if (token !== navigation) return;
    if (err.status === 401) showLogin('نشستت تموم شده، دوباره وارد شو.');
    else layout(h('p', { class: 'error', role: 'alert', tabindex: '-1', 'data-focus': true }, err.message));
  }
}

function showLogin(message = '') {
  navigation++;
  const username = h('input', { type: 'text', id: 'username', required: true, autocomplete: 'username', placeholder: 'iman / fatemeh / mohammad' });
  const password = h('input', { type: 'password', id: 'password', required: true, autocomplete: 'current-password', placeholder: 'رمز عبور' });
  const error = h('p', { class: 'error', role: 'alert' }, message);
  root.replaceChildren(h('main', { class: 'screen' }, h('a', { href: '/' }, 'برگشت به برنامه'), h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        const res = await api('/api/admin/login', {
          method: 'POST',
          body: { username: username.value.trim().toLowerCase(), password: password.value },
        });
        currentAdmin = res.admin;
        tab = 'overview';
        if (currentAdmin?.must_change_password) {
          showChangePassword(true);
        } else {
          guarded(showOverview);
        }
      } catch (err) {
        error.textContent = err.message;
      }
    },
  },
    h('h1', {}, 'ورود به پنل مدیریت'),
    h('p', { class: 'muted', style: 'margin: 0; font-size: 0.85rem;' }, 'کاربران مجاز: Iman, Fatemeh, Mohammad'),
    h('label', { for: 'username' }, 'نام کاربری'), username,
    h('label', { for: 'password' }, 'رمز عبور'), password,
    error,
    h('button', { class: 'primary', type: 'submit' }, 'ورود'))));
  username.focus();
}

function showChangePassword(isMandatory = true) {
  navigation++;
  const newPass = h('input', { type: 'password', id: 'new-pass', required: true, minlength: 3, placeholder: 'حداقل ۳ حرف' });
  const confirmPass = h('input', { type: 'password', id: 'confirm-pass', required: true, minlength: 3, placeholder: 'تکرار رمز عبور جدید' });
  const error = h('p', { class: 'error', role: 'alert' });

  root.replaceChildren(h('main', { class: 'screen' },
    h('form', {
      class: 'card',
      onsubmit: async (event) => {
        event.preventDefault();
        if (newPass.value !== confirmPass.value) {
          error.textContent = 'رمز عبور جدید و تکرار آن یکسان نیستند.';
          return;
        }
        try {
          await api('/api/admin/change-password', {
            method: 'POST',
            body: { new_password: newPass.value },
          });
          if (currentAdmin) currentAdmin.must_change_password = false;
          alert('رمز عبور شما با موفقیت تغییر کرد.');
          tab = 'overview';
          guarded(showOverview);
        } catch (err) {
          error.textContent = err.message;
        }
      },
    },
      h('h2', {}, isMandatory ? 'تغییر رمز عبور (ورود اول)' : 'تغییر رمز عبور'),
      h('p', { class: 'hint' }, `سلام ${currentAdmin?.display_name || ''} عزیز، برای امنیت حساب کاربری لطفاً یک رمز عبور جدید تعیین کنید.`),
      h('label', { for: 'new-pass' }, 'رمز عبور جدید'), newPass,
      h('label', { for: 'confirm-pass' }, 'تکرار رمز عبور جدید'), confirmPass,
      error,
      h('div', { class: 'actions' },
        h('button', { class: 'primary', type: 'submit' }, 'ذخیره رمز عبور و ادامه'),
        !isMandatory && h('button', { class: 'ghost', type: 'button', onclick: () => guarded(showOverview) }, 'انصراف')
      )
    )
  ));
  newPass.focus();
}

async function logout() {
  await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
  currentAdmin = null;
  showLogin();
}

// Tab 1: «افراد و زوج‌ها»
async function showOverview(flashText = '') {
  const token = navigation;
  const { people, dyads, admin_users, current_admin } = await api('/api/admin/overview');
  if (token !== navigation) return;
  if (current_admin) currentAdmin = current_admin;
  if (admin_users) allAdminUsers = admin_users;
  if (currentAdmin?.must_change_password) {
    showChangePassword(true);
    return;
  }
  if (!selectedDyadId && dyads.length > 0) selectedDyadId = dyads[0].dyad_id;

  const personName = h('input', { id: 'person-name', required: true, maxlength: 80, placeholder: 'مثلاً ایمان' });
  const personEmail = h('input', { id: 'person-email', type: 'email', placeholder: 'اختیاری' });
  const personMsg = h('p', { class: 'muted', role: 'status' }, flashText);

  const createPersonForm = h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      personMsg.textContent = 'در حال ساخت...';
      try {
        const res = await api('/api/admin/people', {
          method: 'POST',
          body: { display_name: personName.value, email: personEmail.value },
        });
        const msg = `ساخته شد · کد دعوت: ${res.invite_code}`;
        personMsg.textContent = msg;
        guarded(() => showOverview(msg));
      } catch (err) {
        personMsg.textContent = err.message;
      }
    },
  },
    h('h3', {}, 'افزودن فرد جدید'),
    h('label', { for: 'person-name' }, 'نام نمایشی'), personName,
    h('label', { for: 'person-email' }, 'ایمیل (اختیاری)'), personEmail,
    personMsg,
    h('button', { class: 'primary', type: 'submit' }, 'ساخت کد دعوت'));

  const dyadTypeSelect = h('select', { id: 'dyad-type' },
    h('option', { value: 'couple' }, 'زوج'),
    h('option', { value: 'friends' }, 'دوست'),
    h('option', { value: 'colleagues' }, 'همکار'),
    h('option', { value: 'manager_employee' }, 'مدیر و کارمند'));

  const personASelect = h('select', { id: 'person-a' },
    people.map((p) => h('option', { value: String(p.person_id) }, `${p.display_name} (${p.invite_code})`)));
  const personBSelect = h('select', { id: 'person-b' },
    people.map((p, idx) => h('option', { value: String(p.person_id), selected: idx === 1 }, `${p.display_name} (${p.invite_code})`)));
  const dyadMsg = h('p', { class: 'muted', role: 'status' });

  const createDyadForm = h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      dyadMsg.textContent = 'در حال ثبت رابطه...';
      try {
        await api('/api/admin/dyads', {
          method: 'POST',
          body: {
            dyad_type: dyadTypeSelect.value,
            person_a_id: Number(personASelect.value),
            role_a: 'user',
            person_b_id: Number(personBSelect.value),
            role_b: 'partner',
          },
        });
        guarded(showOverview);
      } catch (err) {
        dyadMsg.textContent = err.message;
      }
    },
  },
    h('h3', {}, 'تعریف رابطه (Dyad) جدید'),
    h('label', { for: 'dyad-type' }, 'نوع رابطه'), dyadTypeSelect,
    h('label', { for: 'person-a' }, 'نفر اول'), personASelect,
    h('label', { for: 'person-b' }, 'نفر دوم'), personBSelect,
    dyadMsg,
    h('button', { class: 'primary', type: 'submit', disabled: people.length < 2 }, 'ثبت رابطه'));

  layout(
    h('h2', { tabindex: '-1', 'data-focus': true }, `افراد (${faDigits(people.length)}) و زوج‌ها (${faDigits(dyads.length)})`),
    h('div', { class: 'answers-grid' }, createPersonForm, createDyadForm),
    h('section', { class: 'card' },
      h('h3', {}, 'فهرست افراد و کدهای دعوت'),
      people.length === 0
        ? h('p', { class: 'muted' }, 'هنوز فردی ثبت نشده.')
        : h('div', { class: 'answers-grid' }, people.map((p) => h('article', { class: 'card' },
          h('div', { class: 'row' },
            h('strong', {}, p.display_name),
            h('span', { class: 'badge' }, p.invite_code)),
          h('p', { class: 'muted' }, [
            `شناسه پژوهشی: P-${p.person_id}`,
            p.research_access === null ? 'رضایت‌نامه: ثبت نشده' : p.research_access ? 'رضایت پژوهشی: بله' : 'رضایت پژوهشی: خیر',
          ].join(' · ')))))),
    h('section', { class: 'card' },
      h('h3', {}, 'فهرست روابط (Dyads)'),
      dyads.length === 0
        ? h('p', { class: 'muted' }, 'هنوز رابطه‌ای ثبت نشده.')
        : h('div', { class: 'answers-grid' }, dyads.map((d) => {
          const analyzeStatus = h('span', { class: 'muted' });
          const analyzeBtn = h('button', {
            class: 'primary',
            onclick: async () => {
              analyzeBtn.disabled = true;
              analyzeStatus.textContent = 'در حال اجرای تحلیل‌گر...';
              try {
                const res = await api(`/api/admin/dyads/${d.dyad_id}/analyze`, { method: 'POST' });
                if (res.skipped === 'missing_api_key') analyzeStatus.textContent = 'رد شد: کلید API جمینای تنظیم نشده.';
                else if (res.skipped === 'insufficient_entries') analyzeStatus.textContent = 'رد شد: داده کافی نیست (حداقل ۲ پاسخ لازمه).';
                else if (res.skipped) analyzeStatus.textContent = `رد شد: ${res.skipped}`;
                else analyzeStatus.textContent = `مدل نسخهٔ ${faDigits(res.version)} ساخته شد.`;
              } catch (err) {
                analyzeStatus.textContent = err.message;
              } finally {
                analyzeBtn.disabled = false;
              }
            },
          }, 'اجرای دستی تحلیل‌گر');
          const apiKeyBadge = d.has_custom_api_key
            ? h('span', { class: 'badge' }, `کلید اختصاصی: ${d.api_key_masked}`)
            : d.has_api_key
              ? h('span', { class: 'badge' }, 'کلید سراسری فعال')
              : h('span', { class: 'badge inactive' }, 'بدون کلید Gemini');

          const apiKeyInput = h('input', {
            type: 'password',
            placeholder: d.has_custom_api_key ? 'تغییر کلید (یا خالی برای حذف)' : 'کلید Gemini (AIza...)',
            autocomplete: 'off',
          });
          const apiKeyStatus = h('span', { class: 'muted', role: 'status' });
          const saveKeyBtn = h('button', {
            type: 'button',
            onclick: async () => {
              saveKeyBtn.disabled = true;
              apiKeyStatus.textContent = 'در حال ذخیره...';
              try {
                const res = await api(`/api/admin/dyads/${d.dyad_id}/api-key`, {
                  method: 'POST',
                  body: { api_key: apiKeyInput.value.trim() },
                });
                apiKeyStatus.textContent = res.has_custom_api_key ? 'کلید اختصاصی ذخیره شد.' : 'کلید اختصاصی حذف شد.';
                apiKeyInput.value = '';
                guarded(showOverview);
              } catch (err) {
                apiKeyStatus.textContent = err.message;
              } finally {
                saveKeyBtn.disabled = false;
              }
            },
          }, 'ذخیره کلید');

          const apiKeySection = h('div', { class: 'follow-edit' },
            h('label', {}, 'کلید اختصاصی API این رابطه'),
            h('div', { class: 'row' }, apiKeyInput, saveKeyBtn),
            apiKeyStatus);

          const isAssignedToMe = currentAdmin && d.assigned_admin_id === currentAdmin.user_id;
          const isUnassigned = !d.assigned_admin_id;
          const canReassign = isUnassigned || isAssignedToMe;

          const assignmentBadge = d.assigned_admin_id
            ? h('span', { class: 'badge', style: isAssignedToMe ? 'background: var(--sage-soft); color: var(--sage); border-color: var(--sage);' : '' },
                icon('assignment_ind', { style: 'font-size: 15px;' }),
                `مسئول: ${d.assigned_admin_name || `مدیر ${d.assigned_admin_id}`}`
              )
            : h('span', { class: 'badge inactive' }, icon('person_outline', { style: 'font-size: 15px;' }), 'تخصیص‌نیافته');

          const assignSelect = h('select', { style: 'width: auto; min-width: 130px; padding: 4px 8px; font-size: 0.85rem;' },
            h('option', { value: '' }, 'بدون مسئول'),
            allAdminUsers.map((u) => h('option', { value: String(u.user_id), selected: d.assigned_admin_id === u.user_id }, u.display_name))
          );
          const assignStatus = h('span', { class: 'muted', style: 'font-size: 0.82rem;' });
          const assignBtn = h('button', {
            type: 'button',
            style: 'padding: 4px 10px; font-size: 0.85rem; min-height: 32px;',
            onclick: async () => {
              assignBtn.disabled = true;
              assignStatus.textContent = 'در حال ثبت...';
              try {
                const targetId = assignSelect.value ? Number(assignSelect.value) : null;
                await api(`/api/admin/dyads/${d.dyad_id}/assign`, {
                  method: 'POST',
                  body: { admin_user_id: targetId },
                });
                assignStatus.textContent = 'مسئول تغییر کرد.';
                guarded(showOverview);
              } catch (err) {
                assignStatus.textContent = err.message;
              } finally {
                assignBtn.disabled = false;
              }
            },
          }, 'تغییر مسئول');

          const assignmentSection = h('div', { class: 'follow-edit', style: 'margin-top: 4px;' },
            h('div', { class: 'row' },
              h('div', { style: 'display: flex; align-items: center; gap: 8px;' },
                h('strong', { style: 'font-size: 0.9rem;' }, 'مدیر مسئول رابطه:'),
                assignmentBadge
              ),
              canReassign
                ? h('div', { style: 'display: flex; align-items: center; gap: 6px;' }, assignSelect, assignBtn)
                : h('span', { class: 'muted', style: 'font-size: 0.82rem;' }, `(فقط ${d.assigned_admin_name || 'مسئول'} می‌تواند تغییر دهد)`)
            ),
            assignStatus
          );

          return h('article', { class: 'card' },
            h('div', { class: 'row' },
              h('strong', {}, `D-${d.dyad_id} · ${DYAD_TYPE_LABELS[d.dyad_type] || d.dyad_type}`),
              apiKeyBadge),
            h('p', {}, d.members.map((m) => `${m.display_name} (${m.role})`).join(' ↔ ')),
            apiKeySection,
            assignmentSection,
            h('div', { class: 'actions' },
              analyzeBtn,
              h('button', {
                onclick: () => { selectedDyadId = d.dyad_id; tab = 'models'; guarded(showModels); },
              }, 'مشاهده مدل‌ها'),
              h('button', {
                onclick: () => { selectedDyadId = d.dyad_id; tab = 'vault'; guarded(showVault); },
              }, 'صندوق پژوهشی'),
              h('button', {
                class: 'ghost danger',
                onclick: async () => {
                  if (!confirm(`آیا از حذف رابطه D-${faDigits(d.dyad_id)} و تمام پیام‌ها و تحلیل‌های آن مطمئن هستید؟`)) return;
                  try {
                    await api(`/api/admin/dyads/${d.dyad_id}`, { method: 'DELETE' });
                    guarded(showOverview);
                  } catch (err) {
                    alert(`خطا در حذف رابطه: ${err.message}`);
                  }
                },
              }, icon('delete', { style: 'font-size: 16px;' }), 'حذف رابطه')),
            analyzeStatus);
        }))));
}

// Tab 2: «سوال‌ها»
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
        `دسته: ${q.category || 'general'}`,
        q.dyad_types === 'all' || !q.dyad_types
          ? 'همه روابط'
          : q.dyad_types.split(',').map((t) => DYAD_TYPE_LABELS[t] || t).join('، '),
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

async function sendTestReminder(button, status) {
  let deviceId = null;
  try {
    deviceId =
      localStorage.getItem('qotd.deviceId') ||
      JSON.parse(localStorage.getItem('qotd.profile') || 'null')?.deviceId ||
      null;
  } catch { /* storage blocked */ }
  if (!deviceId) {
    const manualId = prompt('شناسه فرد (مثلاً 1 برای person-1) یا شناسه دستگاه را وارد کنید:', '');
    if (manualId && manualId.trim()) {
      const trimmed = manualId.trim();
      deviceId = /^\d+$/.test(trimmed) ? `person-${trimmed}` : trimmed;
    }
  }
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
  const allTypeKeys = SPECIFIC_DYAD_TYPES.map(([k]) => k);
  let initialSelectedTypes;
  if (q) {
    if (q.dyad_types) {
      initialSelectedTypes = q.dyad_types === 'all' ? [...allTypeKeys] : q.dyad_types.split(',').filter(Boolean);
    } else if (q.dyad_type && q.dyad_type !== 'all') {
      initialSelectedTypes = [q.dyad_type];
    } else {
      initialSelectedTypes = [...allTypeKeys];
    }
  } else {
    initialSelectedTypes = [...allTypeKeys];
  }

  const selectedTypes = new Set(initialSelectedTypes);

  const draft = q
    ? {
        text: q.text,
        category: q.category || 'general',
        dyad_types: Array.from(selectedTypes),
        answer_type: q.answer_type,
        active: q.active,
        follow_ups: q.follow_ups.map(({ text, max_score }) => ({ text, max_score })),
      }
    : { text: '', category: 'general', dyad_types: Array.from(selectedTypes), answer_type: 'text', active: true, follow_ups: [] };
  const error = h('p', { class: 'error', role: 'alert' });

  const move = (i, delta) => {
    const [item] = draft.follow_ups.splice(i, 1);
    draft.follow_ups.splice(i + delta, 0, item);
    render(`fu-${i + delta}-${delta < 0 ? 'up' : 'down'}`);
  };

  const save = async (event) => {
    event.preventDefault();
    if (saveButton.disabled) return;
    if (selectedTypes.size === 0) {
      error.textContent = 'حداقل یک نوع رابطه را انتخاب کنید.';
      return;
    }
    saveButton.disabled = true;
    const token = navigation;
    try {
      const payload = {
        ...draft,
        dyad_types: selectedTypes.size === allTypeKeys.length ? ['all'] : Array.from(selectedTypes),
      };
      await api(q ? `/api/admin/questions/${q.id}` : '/api/admin/questions', { method: q ? 'PUT' : 'POST', body: payload });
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
    const allChecked = selectedTypes.size === allTypeKeys.length;
    const dyadCheckboxes = h('div', { class: 'checkbox-group' },
      h('label', { class: 'checkbox-item' },
        h('input', {
          type: 'checkbox',
          id: 'dt-all',
          checked: allChecked,
          onchange: (event) => {
            if (event.target.checked) allTypeKeys.forEach((k) => selectedTypes.add(k));
            else selectedTypes.clear();
            render();
          },
        }),
        h('span', {}, 'انتخاب همه')),
      ...SPECIFIC_DYAD_TYPES.map(([typeKey, typeLabel]) =>
        h('label', { class: 'checkbox-item' },
          h('input', {
            type: 'checkbox',
            id: `dt-${typeKey}`,
            checked: selectedTypes.has(typeKey),
            onchange: (event) => {
              if (event.target.checked) selectedTypes.add(typeKey);
              else selectedTypes.delete(typeKey);
              render();
            },
          }),
          h('span', {}, typeLabel))
      )
    );

    layout(h('form', { class: 'card', onsubmit: save },
      h('h2', { tabindex: '-1', 'data-focus': firstRender || null }, q ? 'ویرایش سوال' : 'سوال جدید'),
      h('label', { for: 'q-text' }, 'متن سوال'),
      h('textarea', { id: 'q-text', rows: 3, maxlength: 500, required: true, value: draft.text, oninput: (event) => { draft.text = event.target.value; } }),
      h('p', { class: 'hint' }, 'برای اسم پارتنر {پارتنر} و برای اسم خود کاربر {اسم} بنویس.'),
      h('label', { for: 'q-category' }, 'دسته‌بندی پژوهشی'),
      h('input', { id: 'q-category', value: draft.category, oninput: (event) => { draft.category = event.target.value; } }),
      h('label', {}, 'نوع رابطه (انتخاب چندگانه)'),
      dyadCheckboxes,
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
      if (el?.disabled) el = document.getElementById(focusId.replace(/-(up|down)$/, '-text'));
      el?.focus();
    }
    firstRender = false;
  }

  render();
}

// Helper: dyad selector bar for tabs 3 & 4
function renderDyadSelector(dyads, onSelect) {
  return h('div', { class: 'filters' },
    h('label', { class: 'check' }, 'انتخاب رابطه (مستعار):',
      h('select', {
        onchange: (event) => {
          selectedDyadId = Number(event.target.value);
          onSelect();
        },
      }, dyads.map((d) => h('option', {
        value: String(d.dyad_id),
        selected: d.dyad_id === selectedDyadId,
      }, `D-${d.dyad_id} (${DYAD_TYPE_LABELS[d.dyad_type] || d.dyad_type})`)))));
}

// Tab 3: «تحلیل‌گر و مدل‌ها»
async function showModels() {
  const token = navigation;
  const { dyads } = await api('/api/admin/overview');
  if (token !== navigation) return;
  if (dyads.length === 0) {
    layout(h('h2', { tabindex: '-1', 'data-focus': true }, 'تحلیل‌گر و مدل‌ها'), h('p', { class: 'muted' }, 'هنوز رابطه‌ای تعریف نشده.'));
    return;
  }
  if (!selectedDyadId || !dyads.some((d) => d.dyad_id === selectedDyadId)) {
    selectedDyadId = dyads[0].dyad_id;
  }
  const { models, briefs, shared_views } = await api(`/api/admin/models?dyad_id=${selectedDyadId}`);
  if (token !== navigation) return;

  const triggerStatus = h('span', { class: 'muted' });
  const triggerBtn = h('button', {
    class: 'primary',
    onclick: async () => {
      triggerBtn.disabled = true;
      triggerStatus.textContent = 'در حال اجرای تحلیل‌گر...';
      try {
        const res = await api(`/api/admin/dyads/${selectedDyadId}/analyze`, { method: 'POST' });
        if (res.skipped) triggerStatus.textContent = `رد شد: ${res.skipped}`;
        else guarded(showModels);
      } catch (err) {
        triggerStatus.textContent = err.message;
        triggerBtn.disabled = false;
      }
    },
  }, 'اجرای دستی تحلیل‌گر برای این رابطه');

  layout(
    h('div', { class: 'row' },
      h('h2', { tabindex: '-1', 'data-focus': true }, `تحلیل‌گر و مدل‌ها (D-${selectedDyadId})`),
      h('div', { class: 'actions' }, triggerBtn, triggerStatus)),
    renderDyadSelector(dyads, () => guarded(showModels)),
    h('section', { class: 'card' },
      h('h3', {}, `مدل‌های رابطه (${faDigits(models.length)})`),
      models.length === 0
        ? h('p', { class: 'muted' }, 'هنوز مدلی برای این رابطه تولید نشده.')
        : models.map((m) => h('article', { class: 'card' },
          h('div', { class: 'row' },
            h('strong', {}, `${m.dyad_pseudonym} · نسخهٔ ${faDigits(m.version)}`),
            h('span', { class: 'badge' }, HEALTH_LABELS[m.content?.health_status] || m.content?.health_status || 'نامشخص')),
          h('p', {}, m.content?.summary || ''),
          Array.isArray(m.content?.emergent_tags) && m.content.emergent_tags.length > 0 && h('p', { class: 'muted' }, `برچسب‌های نوظهور: ${m.content.emergent_tags.join(' ، ')}`),
          h('time', { datetime: m.created_at }, faDate(m.created_at))))),
    h('section', { class: 'card' },
      h('h3', {}, `راهنمای مربی (Briefs: ${faDigits(briefs.length)})`),
      briefs.length === 0
        ? h('p', { class: 'muted' }, 'هنوز راهنمایی تولید نشده.')
        : h('div', { class: 'answers-grid' }, briefs.map((b) => h('article', { class: 'card' },
          h('div', { class: 'row' },
            h('strong', {}, `مخاطب: ${b.pseudonym}`),
            h('span', { class: 'badge' }, GATE_LABELS[b.gate_status] || b.gate_status)),
          h('p', {}, b.content?.status_note || ''),
          h('p', { class: 'muted' }, `لحن: ${b.content?.tone_guidance || '-'}`))))),
    h('section', { class: 'card' },
      h('h3', {}, `نمای مشترک (Shared Views: ${faDigits(shared_views.length)})`),
      shared_views.length === 0
        ? h('p', { class: 'muted' }, 'هنوز نمای مشترکی تولید نشده.')
        : shared_views.map((v) => h('article', { class: 'card' },
          h('div', { class: 'row' },
            h('strong', {}, v.dyad_pseudonym),
            h('span', { class: 'badge' }, GATE_LABELS[v.gate_status] || v.gate_status)),
          h('p', {}, v.content?.pulse_summary || '')))));
}

function formatVaultContent(entry) {
  const sourceType = entry.source_type || entry.source;
  if (sourceType === 'daily_answer') {
    try {
      const parsed = JSON.parse(entry.content);
      const mainText = parsed.main ?? parsed.answer ?? entry.content;
      const followUps = Array.isArray(parsed.follow_ups) ? parsed.follow_ups : [];
      return h('div', {},
        parsed.question_text && h('h4', {}, parsed.question_text),
        h('p', {}, `پاسخ اصلی: ${faDigits(mainText)}`),
        followUps.length > 0 && h('ul', {},
          followUps.map((f) => h('li', {}, `${f.question ? `${f.question}: ` : ''}${f.answer ?? f}`))
        )
      );
    } catch {
      return h('p', {}, entry.content);
    }
  }
  return h('p', {}, entry.content);
}

// Tab 4: «صندوق پژوهشی»
async function showVault() {
  const token = navigation;
  const { dyads } = await api('/api/admin/overview');
  if (token !== navigation) return;
  if (dyads.length === 0) {
    layout(h('h2', { tabindex: '-1', 'data-focus': true }, 'صندوق پژوهشی'), h('p', { class: 'muted' }, 'هنوز رابطه‌ای تعریف نشده.'));
    return;
  }
  if (!selectedDyadId || !dyads.some((d) => d.dyad_id === selectedDyadId)) {
    selectedDyadId = dyads[0].dyad_id;
  }
  const vaultRes = await api(`/api/admin/research/vault?dyad_id=${selectedDyadId}`);
  if (token !== navigation) return;
  const {
    entries = [],
    coach_messages = [],
    annotations = [],
    can_view_vault = false,
    assigned_admin_name = null,
  } = vaultRes;

  const noteInput = h('textarea', { id: 'ann-note', rows: 2, required: true, placeholder: 'یادداشت پژوهشی و مشاهده رفتاری...' });
  const tagsInput = h('input', { id: 'ann-tags', placeholder: 'برچسب‌های نوظهور با ویرگول (مثلاً financial_avoidance, soft_startup)' });
  const annForm = h('form', {
    class: 'card',
    onsubmit: async (event) => {
      event.preventDefault();
      const tags = tagsInput.value.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
      await api('/api/admin/research/annotations', {
        method: 'POST',
        body: { dyad_id: selectedDyadId, note: noteInput.value, tags },
      });
      guarded(showVault);
    },
  },
    h('h3', {}, `ثبت یادداشت و برچسب پژوهشی برای D-${selectedDyadId}`),
    h('label', { for: 'ann-note' }, 'مشاهده پژوهشی'), noteInput,
    h('label', { for: 'ann-tags' }, 'برچسب‌ها (Tags)'), tagsInput,
    h('button', { class: 'primary', type: 'submit' }, 'ذخیره یادداشت پژوهشی'));

  const protectedSections = !can_view_vault
    ? h('section', { class: 'card', style: 'border: 1px dashed var(--border); text-align: center; padding: 28px 16px;' },
        icon('lock', { style: 'font-size: 36px; color: var(--primary); margin-bottom: 8px;' }),
        h('h3', { style: 'margin: 0 0 8px;' }, 'ورودی‌های صندوق و پاسخ‌های همراه محافظت‌شده هستند'),
        h('p', { class: 'muted', style: 'margin: 0; font-size: 0.9rem; line-height: 1.6;' },
          assigned_admin_name
            ? `این رابطه به «${assigned_admin_name}» تخصیص داده شده است. طبق ضوابط حریم شخصی، فقط مدیر مسئول امکان مشاهده پیام‌ها و ورودی‌های خام را دارد.`
            : 'این رابطه هنوز به هیچ مدیری تخصیص داده نشده است. برای مشاهده ورودی‌ها، ابتدا از برگه «افراد و زوج‌ها» آن را به خود تخصیص دهید.'
        )
      )
    : [
        h('section', { class: 'card' },
          h('h3', {}, `ورودی‌های صندوق (${faDigits(entries.length)})`),
          entries.length === 0
            ? h('p', { class: 'muted' }, 'هیچ ورودی با رضایت پژوهشی برای این رابطه وجود ندارد.')
            : entries.map((e) => h('article', { class: 'card answer' },
              h('div', { class: 'row' },
                h('strong', {}, `${e.person_label || e.pseudonym} در ${e.dyad_label || e.dyad_pseudonym}`),
                h('span', { class: 'badge' }, `${e.source} · حساسیت: ${e.sensitivity_label}`)),
              formatVaultContent(e),
              h('time', { datetime: e.created_at }, faDate(e.created_at))))),
        h('section', { class: 'card' },
          h('h3', {}, `پاسخ‌های همراه هوشمند (${faDigits(coach_messages.length)})`),
          coach_messages.length === 0
            ? h('p', { class: 'muted' }, 'هنوز پاسخی از همراه برای کاربران دارای رضایت پژوهشی ثبت نشده.')
            : coach_messages.map((cm) => h('article', { class: 'card answer' },
              h('div', { class: 'row' },
                h('strong', {}, `همراه → ${cm.person_label || cm.pseudonym} در ${cm.dyad_label || cm.dyad_pseudonym}`),
                h('span', { class: 'badge' }, GATE_LABELS[cm.gate_status] || cm.gate_status)),
              h('p', {}, cm.content),
              h('time', { datetime: cm.created_at }, faDate(cm.created_at))))),
      ];

  layout(
    h('h2', { tabindex: '-1', 'data-focus': true }, `صندوق پژوهشی با نام مستعار (D-${selectedDyadId})`),
    h('p', { class: 'hint' }, 'فقط ورودی‌های افرادی که در فرم رضایت‌نامه گزینهٔ «دسترسی پژوهشی» را تایید کرده‌اند نمایش داده می‌شود.'),
    renderDyadSelector(dyads, () => guarded(showVault)),
    annForm,
    h('section', { class: 'card' },
      h('h3', {}, `یادداشت‌های پژوهشی (${faDigits(annotations.length)})`),
      annotations.length === 0
        ? h('p', { class: 'muted' }, 'هنوز یادداشتی ثبت نشده.')
        : annotations.map((a) => h('article', { class: 'card' },
          h('p', {}, a.note),
          a.tags.length > 0 && h('p', { class: 'muted' }, `برچسب‌ها: ${a.tags.join(' · ')}`),
          h('time', { datetime: a.created_at }, faDate(a.created_at))))),
    ...(Array.isArray(protectedSections) ? protectedSections : [protectedSections]));
}

// Tab 5: «گزارش دروازه امنیت»
async function showGateLogs() {
  const token = navigation;
  const { logs } = await api('/api/admin/gate-logs');
  if (token !== navigation) return;
  layout(
    h('h2', { tabindex: '-1', 'data-focus': true }, `گزارش دروازه امنیت (${faDigits(logs.length)})`),
    logs.length === 0
      ? h('p', { class: 'muted' }, 'هنوز گزارشی از دروازه امنیت ثبت نشده.')
      : h('div', { class: 'answers-grid' }, logs.map((l) => h('article', { class: 'card' },
        h('div', { class: 'row' },
          h('strong', {}, `${l.target_type} #${faDigits(l.target_id)}`),
          h('span', { class: 'badge' }, GATE_LABELS[l.decision] || l.decision)),
        h('p', {}, `امتیاز ریسک نشت: ${faDigits(l.leak_risk_score)} از ۱۰۰`),
        h('p', { class: 'muted' }, l.reason),
        h('time', { datetime: l.created_at }, faDate(l.created_at))))));
}

guarded(showOverview);
