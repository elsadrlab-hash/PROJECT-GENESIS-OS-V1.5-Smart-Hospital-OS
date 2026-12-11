import { createClient } from '@supabase/supabase-js';

export function setupSync({ el, status, getWorkspace, setWorkspace }) {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const show = (message, error = false) => status('sync-status', message, error);
  if (!url || !publishableKey?.startsWith('sb_publishable_')) {
    show('الربط غير مفعّل في هذه النسخة. السجل محفوظ على هذا الجهاز.');
    return;
  }

  const client = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const table = () => client.from('lab_demo_workspaces');
  let user;
  let loadedVersion;
  let originalSnapshot;

  function render() {
    el('signin').hidden = Boolean(user);
    el('account-actions').hidden = !user;
    el('storage-status').textContent = 'حفظ محلي · المزامنة يدوية';
  }

  async function action(operation) {
    el('account-controls').inert = true;
    try {
      await operation();
    } catch {
      show('تعذّر إكمال العملية. تأكدي من الحساب واتصال مشروع Supabase.', true);
    } finally {
      el('account-controls').inert = false;
    }
  }

  el('signin').addEventListener('submit', (event) => {
    event.preventDefault();
    void action(async () => {
      const credentials = { email: el('email').value.trim(), password: el('password').value };
      el('password').value = '';
      const result = await client.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      user = result.data.user;
      loadedVersion = undefined;
      originalSnapshot = undefined;
      render();
      show('تم تسجيل الدخول. استرجعي نسخة الحساب قبل أول حفظ.');
    });
  });

  el('pull').addEventListener('click', () => void action(async () => {
    const result = await table().select('data, revision').eq('user_id', user.id).maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) {
      loadedVersion = null;
      show('الحساب لا يحتوي على نسخة محفوظة. تقدري الآن تحفظي السجل المحلي.');
      return;
    }
    const remote = result.data.data;
    if (remote?.version !== 1 || !Array.isArray(remote.pages)) throw new Error('Unsupported snapshot');
    const current = JSON.stringify(getWorkspace());
    if (getWorkspace().pages.length && current !== JSON.stringify(remote)
      && current !== originalSnapshot && !window.confirm('استرجاع نسخة الحساب يستبدل السجل المحلي الحالي. هل تريدي المتابعة؟')) return;
    setWorkspace(remote);
    loadedVersion = result.data.revision;
    originalSnapshot = JSON.stringify(remote);
    show('تم استرجاع سجل الحساب.');
  }));

  el('push').addEventListener('click', () => void action(async () => {
    if (loadedVersion === undefined) {
      show('استرجعي نسخة الحساب أولًا حتى يتأكد النظام من الإصدار الحالي.', true);
      return;
    }
    const data = getWorkspace();
    const revision = (loadedVersion ?? 0) + 1;
    const result = loadedVersion === null
      ? await table().insert({ user_id: user.id, data, revision }).select('revision').single()
      : await table().update({ data, revision }).eq('user_id', user.id).eq('revision', loadedVersion).select('revision').maybeSingle();
    if (result.error?.code === '23505' || (!result.error && !result.data)) {
      loadedVersion = undefined;
      show('فيه إصدار أحدث في الحساب. استرجعيه قبل إعادة الحفظ.', true);
      return;
    }
    if (result.error) throw result.error;
    loadedVersion = result.data.revision;
    originalSnapshot = JSON.stringify(data);
    show('تم حفظ السجل الاصطناعي في Supabase.');
  }));

  el('signout').addEventListener('click', () => void action(async () => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    user = undefined;
    loadedVersion = undefined;
    originalSnapshot = undefined;
    render();
    show('تم تسجيل الخروج. السجل المحلي الاصطناعي متاح على هذا الجهاز.');
  }));

  el('account-controls').hidden = false;
  show('حسابات الاختبار فقط. الحفظ يرسل الصفوف المراجعة والنص المستخرج، والصور تبقى في الذاكرة أثناء المراجعة.');
  render();
}
