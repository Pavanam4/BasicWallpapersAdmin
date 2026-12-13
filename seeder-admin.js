// Seeder Music Admin Module — uses Seeder's Firestore REST API (playmusic-1bcca)
// Kept completely isolated from Basic Wallpaper's Supabase/Firebase project.
(function () {
  const SEEDER_PROJECT = 'playmusic-1bcca';
  const FS_BASE = `https://firestore.googleapis.com/v1/projects/${SEEDER_PROJECT}/databases/(default)/documents`;

  function notify(msg, type) {
    if (typeof showToast === 'function') {
      showToast(msg, type || 'info');
    } else {
      alert(msg);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fsString(val) {
    return { stringValue: String(val ?? '') };
  }

  function fsGetString(fields, key, fallback = '') {
    return fields?.[key]?.stringValue ?? fallback;
  }

  function fsGetInt(fields, key, fallback = 0) {
    const v = fields?.[key]?.integerValue;
    return v !== undefined ? Number(v) : fallback;
  }

  async function loadUpdateConfig() {
    try {
      const res = await fetch(`${FS_BASE}/seeder_config/update`);
      if (res.ok) {
        const doc = await res.json();
        const f = doc.fields || {};
        const version = fsGetString(f, 'version', '1.6.1');
        const buildNumber = fsGetInt(f, 'buildNumber', 3);
        const sizeMB = fsGetString(f, 'sizeMB', '58.9 MB');
        const apkUrl = fsGetString(
          f,
          'apkUrl',
          'https://github.com/Pavanam4/Seeder/releases/latest/download/seeder-release.apk'
        );
        const notes = fsGetString(f, 'notes', '');

        document.getElementById('seeder-upd-version').value = version;
        document.getElementById('seeder-upd-build').value = buildNumber;
        document.getElementById('seeder-upd-size').value = sizeMB;
        document.getElementById('seeder-upd-url').value = apkUrl;
        document.getElementById('seeder-upd-notes').value = notes;

        document.getElementById('seeder-stat-version').innerText = `v${version}`;
        document.getElementById('seeder-stat-size').innerText = sizeMB || '—';
        return;
      }
    } catch (_) {}

    // Fallback to live version.json
    try {
      const vRes = await fetch(`https://seeder-07.vercel.app/version.json?t=${Date.now()}`);
      if (vRes.ok) {
        const v = await vRes.json();
        document.getElementById('seeder-upd-version').value = v.version || '1.6.1';
        document.getElementById('seeder-upd-build').value = v.buildNumber || 3;
        document.getElementById('seeder-upd-size').value = v.sizeMB || '58.9 MB';
        document.getElementById('seeder-upd-url').value =
          v.apkUrl || 'https://github.com/Pavanam4/Seeder/releases/latest/download/seeder-release.apk';
        document.getElementById('seeder-upd-notes').value = v.notes || '';
        document.getElementById('seeder-stat-version').innerText = `v${v.version || '—'}`;
        document.getElementById('seeder-stat-size').innerText = v.sizeMB || '—';
      }
    } catch (_) {}
  }

  async function loadFeedback() {
    const container = document.getElementById('seeder-feedback-list');
    try {
      const res = await fetch(`${FS_BASE}/seeder_feedback?pageSize=50`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const docs = (data.documents || []).sort((a, b) => {
        const ta = fsGetString(a.fields, 'createdAt', '');
        const tb = fsGetString(b.fields, 'createdAt', '');
        return tb.localeCompare(ta);
      });

      document.getElementById('seeder-stat-feedback').innerText = docs.length;
      const openCount = docs.filter(d => fsGetString(d.fields, 'status', 'open') !== 'resolved').length;
      const badge = document.getElementById('seeder-feedback-badge');
      if (badge) {
        badge.innerText = openCount;
        badge.style.display = openCount > 0 ? 'inline-block' : 'none';
      }

      if (docs.length === 0) {
        container.innerHTML = `<div style="color:#98A2B3;font-size:0.9rem;padding:12px 0;">No feedback or help reports yet.</div>`;
        return;
      }

      container.innerHTML = docs.map(doc => {
        const id = doc.name.split('/').pop();
        const f = doc.fields || {};
        const category = escapeHtml(fsGetString(f, 'category', 'General'));
        const message = escapeHtml(fsGetString(f, 'message', ''));
        const userName = escapeHtml(fsGetString(f, 'userName', 'Guest'));
        const userEmail = escapeHtml(fsGetString(f, 'userEmail', ''));
        const appVersion = escapeHtml(fsGetString(f, 'appVersion', ''));
        const createdAt = fsGetString(f, 'createdAt', '');
        const status = fsGetString(f, 'status', 'open');
        const dateStr = createdAt ? new Date(createdAt).toLocaleString() : '';

        return `
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px 16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:0.72rem;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(127,86,217,0.22);color:#c4b5fd;">${category}</span>
                <strong style="color:#fff;font-size:0.9rem;">${userName}</strong>
                ${userEmail ? `<span style="color:#98A2B3;font-size:0.78rem;">${userEmail}</span>` : ''}
                ${appVersion ? `<span style="color:#667085;font-size:0.74rem;">v${appVersion}</span>` : ''}
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:0.72rem;color:${status === 'resolved' ? '#34d399' : '#f59e0b'};font-weight:700;">${status === 'resolved' ? 'Resolved' : 'Open'}</span>
                <span style="font-size:0.74rem;color:#667085;">${escapeHtml(dateStr)}</span>
                <button onclick="deleteSeederDoc('seeder_feedback','${id}')" style="background:rgba(239,68,68,0.16);border:1px solid rgba(239,68,68,0.3);color:#f87171;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;">Delete</button>
              </div>
            </div>
            <div style="color:#e4e4e7;font-size:0.88rem;line-height:1.45;white-space:pre-wrap;">${message}</div>
          </div>`;
      }).join('');
    } catch (err) {
      container.innerHTML = `<div style="color:#f87171;font-size:0.88rem;">Could not load feedback: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadNotifications() {
    const container = document.getElementById('seeder-notifs-list');
    try {
      const res = await fetch(`${FS_BASE}/seeder_notifications?pageSize=30`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const docs = (data.documents || []).sort((a, b) => {
        const ta = fsGetString(a.fields, 'createdAt', '');
        const tb = fsGetString(b.fields, 'createdAt', '');
        return tb.localeCompare(ta);
      });

      document.getElementById('seeder-stat-notifs').innerText = docs.length;

      if (docs.length === 0) {
        container.innerHTML = `<div style="color:#98A2B3;font-size:0.9rem;padding:10px 0;">No notifications sent yet.</div>`;
        return;
      }

      container.innerHTML = docs.map(doc => {
        const id = doc.name.split('/').pop();
        const f = doc.fields || {};
        const title = escapeHtml(fsGetString(f, 'title', ''));
        const body = escapeHtml(fsGetString(f, 'body', ''));
        const tag = escapeHtml(fsGetString(f, 'tag', 'News'));
        const createdAt = fsGetString(f, 'createdAt', '');
        const dateStr = createdAt ? new Date(createdAt).toLocaleString() : '';

        return `
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px 15px;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <span style="font-size:0.68rem;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(52,211,153,0.16);color:#6ee7b7;">${tag}</span>
                <strong style="color:#fff;font-size:0.9rem;">${title}</strong>
                <span style="font-size:0.72rem;color:#667085;">${escapeHtml(dateStr)}</span>
              </div>
              <div style="color:#cbd5e1;font-size:0.84rem;">${body}</div>
            </div>
            <button onclick="deleteSeederDoc('seeder_notifications','${id}')" style="background:rgba(239,68,68,0.16);border:1px solid rgba(239,68,68,0.3);color:#f87171;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;flex-shrink:0;">Delete</button>
          </div>`;
      }).join('');
    } catch (err) {
      container.innerHTML = `<div style="color:#f87171;font-size:0.88rem;">Could not load notifications: ${escapeHtml(err.message)}</div>`;
    }
  }

  window.loadSeederAdmin = async function () {
    await Promise.all([loadUpdateConfig(), loadFeedback(), loadNotifications()]);
  };

  window.sendSeederNotification = async function () {
    const title = document.getElementById('seeder-notif-title').value.trim();
    const body = document.getElementById('seeder-notif-body').value.trim();
    const tag = document.getElementById('seeder-notif-tag').value;
    if (!title || !body) {
      notify('Enter both a notification title and message.', 'error');
      return;
    }

    try {
      const res = await fetch(`${FS_BASE}/seeder_notifications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            title: fsString(title),
            body: fsString(body),
            tag: fsString(tag),
            createdAt: fsString(new Date().toISOString()),
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      document.getElementById('seeder-notif-title').value = '';
      document.getElementById('seeder-notif-body').value = '';
      notify('Push notification sent to Seeder app!', 'success');
      await loadNotifications();
    } catch (err) {
      notify(`Failed to send notification: ${err.message}`, 'error');
    }
  };

  window.saveSeederUpdateConfig = async function () {
    const version = document.getElementById('seeder-upd-version').value.trim();
    const buildNumber = parseInt(document.getElementById('seeder-upd-build').value, 10) || 1;
    const sizeMB = document.getElementById('seeder-upd-size').value.trim() || '58.9 MB';
    const apkUrl = document.getElementById('seeder-upd-url').value.trim();
    const notes = document.getElementById('seeder-upd-notes').value.trim();

    if (!version || !apkUrl) {
      notify('Version and APK URL are required.', 'error');
      return;
    }

    try {
      const res = await fetch(`${FS_BASE}/seeder_config/update`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            version: fsString(version),
            buildNumber: { integerValue: String(buildNumber) },
            sizeMB: fsString(sizeMB),
            apkUrl: fsString(apkUrl),
            notes: fsString(notes),
            updatedAt: fsString(new Date().toISOString()),
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      document.getElementById('seeder-stat-version').innerText = `v${version}`;
      document.getElementById('seeder-stat-size').innerText = sizeMB;
      notify(`Update config v${version} (${sizeMB}) published live!`, 'success');
    } catch (err) {
      notify(`Failed to publish update config: ${err.message}`, 'error');
    }
  };

  window.copySeederVersionJson = function () {
    const payload = {
      version: document.getElementById('seeder-upd-version').value.trim() || '1.6.1',
      buildNumber: parseInt(document.getElementById('seeder-upd-build').value, 10) || 3,
      sizeMB: document.getElementById('seeder-upd-size').value.trim() || '58.9 MB',
      apkUrl: document.getElementById('seeder-upd-url').value.trim(),
      notes: document.getElementById('seeder-upd-notes').value.trim(),
    };
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    notify('Copied version.json to clipboard!', 'success');
  };

  window.polishSeederNotification = async function () {
    const titleEl = document.getElementById('seeder-notif-title');
    const bodyEl = document.getElementById('seeder-notif-body');
    const tagEl = document.getElementById('seeder-notif-tag');
    const btn = document.getElementById('seeder-ai-polish-btn');

    const draftTitle = titleEl.value.trim();
    const draftBody = bodyEl.value.trim();
    if (!draftTitle && !draftBody) {
      notify('Write a rough title or message first, then click AI Polish.', 'warning');
      return;
    }

    let apiKey = '';
    try {
      const saved = JSON.parse(localStorage.getItem('basic_wallpaper_admin_settings') || '{}');
      apiKey = (saved.geminiApiKey || '').trim();
    } catch (_) {}

    if (!apiKey) {
      if (typeof openGeminiKeyModal === 'function') {
        openGeminiKeyModal(() => window.polishSeederNotification());
      } else {
        notify('Please configure your Gemini API key first.', 'warning');
      }
      return;
    }

    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '✨ Polishing...';
    }

    try {
      const prompt = [
        'You are a product writer for Seeder, a sleek music & podcast streaming Android app.',
        'Rewrite the following rough push notification draft into a crisp, clear, friendly, professional Android push notification.',
        'Rules: Keep title under 45 characters (optional 1 relevant emoji max). Keep message under 140 characters, natural English, zero typos, high clarity. Choose the best tag from: News, Update, Fix, Alert.',
        `Draft Title: ${draftTitle || '(none)'}`,
        `Draft Message: ${draftBody || '(none)'}`,
        'Respond ONLY with raw JSON: {"title":"...","body":"...","tag":"Update"}',
      ].join('\n');

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4 },
          }),
        }
      );

      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('Unexpected AI response');
      const polished = JSON.parse(jsonMatch[0]);

      if (polished.title) titleEl.value = polished.title;
      if (polished.body) bodyEl.value = polished.body;
      if (['News', 'Update', 'Fix', 'Alert'].includes(polished.tag)) {
        tagEl.value = polished.tag;
      }
      notify('Notification polished with AI!', 'success');
    } catch (err) {
      notify(`AI Polish failed: ${err.message}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
    }
  };

  window.deleteSeederDoc = async function (collection, id) {
    if (!confirm('Delete this item permanently?')) return;
    try {
      const res = await fetch(`${FS_BASE}/${collection}/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      notify('Deleted.', 'success');
      if (collection === 'seeder_feedback') await loadFeedback();
      else await loadNotifications();
    } catch (err) {
      notify(`Delete failed: ${err.message}`, 'error');
    }
  };
})();
