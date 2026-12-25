// Seeder Music Admin Module — uses Seeder's Supabase (seeder-music) + RTDB + legacy Firestore fallback
// Kept completely isolated from Basic Wallpaper's Supabase/Firebase project.
(function () {
  const SEEDER_PROJECT = 'playmusic-1bcca';
  const FS_BASE = `https://firestore.googleapis.com/v1/projects/${SEEDER_PROJECT}/databases/(default)/documents`;
  const SEEDER_SUPABASE_URL = 'https://olpgzrwgelpimbkskosh.supabase.co/rest/v1';
  const SEEDER_SUPABASE_KEY = 'sb_publishable_DbOqnKkktGFd7WzIdRBuqw_OAQc9WqZ';
  const RTDB_URL = 'https://playmusic-1bcca-default-rtdb.asia-southeast1.firebasedatabase.app/seeder_analytics.json';
  const RTDB_BASE = 'https://playmusic-1bcca-default-rtdb.asia-southeast1.firebasedatabase.app/seeder_analytics';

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

  function fsGetBool(fields, key, fallback = false) {
    const v = fields?.[key]?.booleanValue;
    return v !== undefined ? !!v : fallback;
  }

  function relativeTimeStr(isoStr) {
    if (!isoStr) return 'Unknown';
    const ms = Date.parse(isoStr);
    if (Number.isNaN(ms)) return 'Unknown';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 15) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(ms).toLocaleDateString();
  }

  function isRecentlyOnline(isOnlineFlag, isoStr, windowMs = 95000) {
    if (!isOnlineFlag || !isoStr) return false;
    const ms = Date.parse(isoStr);
    if (Number.isNaN(ms)) return false;
    return Date.now() - ms <= windowMs;
  }

  async function fetchSupabaseTable(table, limit = 300) {
    try {
      const res = await fetch(`${SEEDER_SUPABASE_URL}/${table}?select=*&limit=${limit}`, {
        headers: { apikey: SEEDER_SUPABASE_KEY },
      });
      if (!res.ok) return null;
      const rows = await res.json();
      return Array.isArray(rows) ? rows : null;
    } catch (_) {
      return null;
    }
  }

  async function fetchCollectionDocs(collection, pageSize = 200) {
    try {
      const res = await fetch(`${FS_BASE}/${collection}?pageSize=${pageSize}`);
      if (res.status === 429) {
        _analyticsState.quotaExceeded = true;
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      return data.documents || [];
    } catch (_) {
      return null;
    }
  }

  async function fetchDocFields(path) {
    try {
      const res = await fetch(`${FS_BASE}/${path}`);
      if (res.status === 429) {
        _analyticsState.quotaExceeded = true;
        return null;
      }
      if (res.status === 404) return {};
      if (!res.ok) return null;
      const data = await res.json();
      return data.fields || {};
    } catch (_) {
      return null;
    }
  }

  const ANALYTICS_CACHE_KEY = 'seeder_admin_analytics_cache_v2';

  let _analyticsState = {
    devices: [],
    visitors: [],
    deviceFilter: 'all',
    webFilter: 'all',
    liveEnabled: true,
    pollTimer: null,
    eventSource: null,
    rtdbRoot: null,
    quotaExceeded: false,
    lastSlowFetchMs: 0,
    cachedBindings: [],
    cachedSessions: [],
    cachedUsers: [],
  };

  function pageLabel(pv) {
    switch (pv) {
      case 'mobile-download':
        return 'Mobile APK Site';
      case 'download-site':
        return '/download Site';
      case 'web-player':
        return 'Desktop Web Player';
      case 'qr-auth':
        return 'QR Auth';
      case 'email-verify':
        return 'Email Verify';
      default:
        return pv || 'Website';
    }
  }

  window.setSeederDeviceFilter = function (filter) {
    _analyticsState.deviceFilter = filter;
    document.querySelectorAll('#seeder-device-filter-pills button').forEach((btn) => {
      const active = btn.getAttribute('data-df') === filter;
      btn.style.background = active ? '#FBBF24' : 'rgba(255,255,255,0.06)';
      btn.style.color = active ? '#0A0A0C' : '#cbd5e1';
      btn.style.border = active ? 'none' : '1px solid rgba(255,255,255,0.1)';
    });
    window.renderSeederAnalyticsLists();
  };

  window.setSeederWebFilter = function (filter) {
    _analyticsState.webFilter = filter;
    document.querySelectorAll('#seeder-web-filter-pills button').forEach((btn) => {
      const active = btn.getAttribute('data-wf') === filter;
      btn.style.background = active ? '#38bdf8' : 'rgba(255,255,255,0.06)';
      btn.style.color = active ? '#082f49' : '#cbd5e1';
      btn.style.border = active ? 'none' : '1px solid rgba(255,255,255,0.1)';
    });
    window.renderSeederAnalyticsLists();
  };

  window.toggleSeederLiveSync = function () {
    _analyticsState.liveEnabled = !_analyticsState.liveEnabled;
    const btn = document.getElementById('seeder-live-toggle-btn');
    const badge = document.getElementById('seeder-live-badge');
    if (btn) {
      btn.innerText = _analyticsState.liveEnabled ? 'Pause Auto-Sync' : 'Resume Auto-Sync';
      btn.style.background = _analyticsState.liveEnabled ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.07)';
      btn.style.color = _analyticsState.liveEnabled ? '#6ee7b7' : '#e2e8f0';
    }
    if (badge) {
      badge.innerText = _analyticsState.liveEnabled ? '● LIVE REAL-TIME' : '⏸ PAUSED';
      badge.style.background = _analyticsState.liveEnabled ? 'rgba(52,211,153,0.16)' : 'rgba(251,191,36,0.15)';
      badge.style.color = _analyticsState.liveEnabled ? '#34d399' : '#FBBF24';
    }
    if (_analyticsState.liveEnabled) {
      startRtdbStream();
      window.loadSeederLiveAnalytics(true);
    } else if (_analyticsState.eventSource) {
      _analyticsState.eventSource.close();
      _analyticsState.eventSource = null;
    }
  };

  function localDateKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isoToLocalDateKey(isoStr) {
    if (!isoStr) return '';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return '';
    return localDateKey(dt);
  }

  function getDeviceInstallStatus(d) {
    if (d.installState === 'deleted') return 'deleted';
    const lastHeartbeat = d.lastBackgroundAliveAt || d.lastSeenAt || '';
    const ms = Date.parse(lastHeartbeat);
    if (!Number.isNaN(ms)) {
      const ageDays = (Date.now() - ms) / (1000 * 60 * 60 * 24);
      if (ageDays > 7) return 'deleted';
    }
    return 'installed';
  }

  window.setSeederDeviceInstallState = async function (deviceId, nextState) {
    try {
      const safeId = String(deviceId).replace(/[^a-zA-Z0-9_-]/g, '_');
      const res = await fetch(`${RTDB_BASE}/app_devices/${safeId}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: String(deviceId),
          installState: String(nextState),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      notify(nextState === 'deleted' ? 'Marked device as uninstalled/deleted.' : 'Restored device as installed.', 'success');
      await window.loadSeederLiveAnalytics(false);
    } catch (err) {
      notify(`Could not update device state: ${err.message}`, 'error');
    }
  };

  window.renderSeederAnalyticsLists = function () {
    const devContainer = document.getElementById('seeder-devices-list');
    const webContainer = document.getElementById('seeder-web-visitors-list');
    const devCountEl = document.getElementById('seeder-devices-count');
    const webCountEl = document.getElementById('seeder-web-visitors-count');
    const searchVal = (document.getElementById('seeder-device-search')?.value || '').trim().toLowerCase();

    if (devContainer) {
      const filteredDevices = _analyticsState.devices.filter((d) => {
        if (_analyticsState.deviceFilter === 'live' && !d.isLiveNow) return false;
        if (_analyticsState.deviceFilter === 'installed' && d.computedStatus !== 'installed') return false;
        if (_analyticsState.deviceFilter === 'deleted' && d.computedStatus !== 'deleted') return false;
        if (_analyticsState.deviceFilter === 'signed' && !d.userEmail && d.authState !== 'signed_in') return false;
        if (searchVal) {
          const hay = `${d.deviceLabel} ${d.deviceId} ${d.userName} ${d.userEmail} ${d.appVersion} ${d.androidVersion}`.toLowerCase();
          if (!hay.includes(searchVal)) return false;
        }
        return true;
      });
      if (devCountEl) devCountEl.innerText = filteredDevices.length;

      if (filteredDevices.length === 0) {
        devContainer.innerHTML = `<div style="color:#98A2B3;font-size:0.86rem;padding:12px 0;">No installed devices match this filter yet.</div>`;
      } else {
        devContainer.innerHTML = filteredDevices.map((d) => {
          const isDeleted = d.computedStatus === 'deleted';
          const statusBadge = d.isLiveNow
            ? `<span style="font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(52,211,153,0.18);color:#34d399;border:1px solid rgba(52,211,153,0.35);">● LIVE NOW</span>`
            : isDeleted
              ? `<span style="font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(239,68,68,0.16);color:#f87171;">✕ UNINSTALLED (>7d)</span>`
              : `<span style="font-size:0.68rem;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(52,211,153,0.10);color:#6ee7b7;">✓ Installed · ${escapeHtml(relativeTimeStr(d.lastSeenAt))}</span>`;
          const verBadge = d.appVersion
            ? `<span style="font-size:0.68rem;font-weight:700;padding:2px 7px;border-radius:6px;background:rgba(167,139,250,0.16);color:#c4b5fd;">v${escapeHtml(d.appVersion)}${d.buildNumber ? ` (b${d.buildNumber})` : ''}</span>`
            : `<span style="font-size:0.68rem;font-weight:600;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,0.05);color:#94a3b8;">Legacy Install</span>`;
          const osBadge = d.androidVersion
            ? `<span style="font-size:0.68rem;font-weight:600;padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.13);color:#7dd3fc;">Android ${escapeHtml(d.androidVersion)}</span>`
            : '';
          const nowPlaying = d.currentTrackTitle
            ? `<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:rgba(251,191,36,0.09);border:1px solid rgba(251,191,36,0.2);color:#fde68a;font-size:0.78rem;display:flex;align-items:center;gap:6px;">
                 <span>${d.isPlaying ? '♫ Playing:' : '⏸ Paused:'}</span>
                 <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(d.currentTrackTitle)}</strong>
                 ${d.currentTrackArtist ? `<span style="color:#cbd5e1;opacity:0.8;">· ${escapeHtml(d.currentTrackArtist)}</span>` : ''}
               </div>`
            : '';
          const firstStr = d.firstSeenAt ? new Date(d.firstSeenAt).toLocaleDateString() : '—';
          const lastExact = d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
          const toggleActionBtn = isDeleted
            ? `<button type="button" onclick="setSeederDeviceInstallState('${escapeHtml(d.deviceId)}','installed')" style="background:rgba(52,211,153,0.14);border:1px solid rgba(52,211,153,0.3);color:#6ee7b7;padding:2px 7px;border-radius:6px;font-size:0.68rem;font-weight:700;cursor:pointer;">Mark Installed</button>`
            : `<button type="button" onclick="setSeederDeviceInstallState('${escapeHtml(d.deviceId)}','deleted')" style="background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.26);color:#fca5a5;padding:2px 7px;border-radius:6px;font-size:0.68rem;font-weight:700;cursor:pointer;">Mark Deleted</button>`;

          return `
            <div style="background:rgba(255,255,255,0.03);border:1px solid ${d.isLiveNow ? 'rgba(52,211,153,0.3)' : (isDeleted ? 'rgba(239,68,68,0.24)' : 'rgba(255,255,255,0.08)')};border-radius:12px;padding:12px 14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
                <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <strong style="color:#fff;font-size:0.9rem;">${escapeHtml(d.deviceLabel)}</strong>
                  ${verBadge}
                  ${osBadge}
                </div>
                ${statusBadge}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.8rem;color:#cbd5e1;">
                <span>
                  👤 <strong>${escapeHtml(d.userName || 'Guest Listener')}</strong>
                  ${d.userEmail ? `<span style="color:#94a3b8;"> · ${escapeHtml(d.userEmail)}</span>` : ''}
                </span>
                <span style="color:#64748b;font-size:0.72rem;font-family:monospace;">${escapeHtml(d.deviceId.slice(0, 18))}</span>
              </div>
              ${nowPlaying}
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:7px;font-size:0.72rem;color:#64748b;">
                <span>Opens: <strong style="color:#cbd5e1;">${d.openCount || 1}</strong> · First: ${escapeHtml(firstStr)}</span>
                <span style="display:flex;align-items:center;gap:8px;">
                  <span>Last: ${escapeHtml(lastExact)} (${escapeHtml(relativeTimeStr(d.lastSeenAt))})</span>
                  ${toggleActionBtn}
                </span>
              </div>
            </div>`;
        }).join('');
      }
    }

    if (webContainer) {
      const filteredWeb = _analyticsState.visitors.filter((v) => {
        if (_analyticsState.webFilter === 'live' && !v.isLiveNow) return false;
        if (_analyticsState.webFilter === 'apk' && !v.apkDownloaded) return false;
        if (_analyticsState.webFilter === 'mobile' && v.deviceType !== 'mobile') return false;
        return true;
      });
      if (webCountEl) webCountEl.innerText = filteredWeb.length;

      if (filteredWeb.length === 0) {
        webContainer.innerHTML = `<div style="color:#98A2B3;font-size:0.86rem;padding:12px 0;">No website visitors recorded yet.</div>`;
      } else {
        webContainer.innerHTML = filteredWeb.map((v) => {
          const liveBadge = v.isLiveNow
            ? `<span style="font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(52,211,153,0.18);color:#34d399;border:1px solid rgba(52,211,153,0.35);">● ON SITE</span>`
            : `<span style="font-size:0.68rem;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.06);color:#94a3b8;">${escapeHtml(relativeTimeStr(v.lastSeenAt))}</span>`;
          const apkBadge = v.apkDownloaded
            ? `<span style="font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(251,191,36,0.18);color:#FBBF24;">⬇ APK Clicked (${v.apkClickCount || 1})</span>`
            : '';
          const pageBadge = `<span style="font-size:0.68rem;font-weight:700;padding:2px 8px;border-radius:6px;background:rgba(56,189,248,0.14);color:#7dd3fc;">${escapeHtml(pageLabel(v.pageView))}</span>`;
          const lastExact = v.lastSeenAt ? new Date(v.lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

          return `
            <div style="background:rgba(255,255,255,0.03);border:1px solid ${v.isLiveNow ? 'rgba(56,189,248,0.32)' : 'rgba(255,255,255,0.08)'};border-radius:12px;padding:12px 14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
                <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <strong style="color:#fff;font-size:0.88rem;">${v.deviceType === 'mobile' ? '📱' : '🖥️'} ${escapeHtml(v.os)} · ${escapeHtml(v.browser)}</strong>
                  ${pageBadge}
                  ${apkBadge}
                </div>
                ${liveBadge}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.78rem;color:#cbd5e1;">
                <span>
                  ${v.userEmail || v.userName ? `👤 ${escapeHtml(v.userName || v.userEmail)}` : `Screen ${escapeHtml(v.screenSize || '—')} · ${escapeHtml(v.timezone || '')}`}
                </span>
                <span>Loads: <strong>${v.openCount || 1}</strong> · ${escapeHtml(lastExact)}</span>
              </div>
            </div>`;
        }).join('');
      }
    }
  };

  function applyRtdbUpdate(root, path, data, isPatch) {
    if (!path || path === '/') {
      if (isPatch && data && typeof data === 'object') {
        return { ...(root || {}), ...data };
      }
      return data && typeof data === 'object' ? data : {};
    }
    const parts = path.split('/').filter(Boolean);
    const nextRoot = { ...(root || {}) };
    let cursor = nextRoot;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      cursor[k] = cursor[k] && typeof cursor[k] === 'object' ? { ...cursor[k] } : {};
      cursor = cursor[k];
    }
    const leaf = parts[parts.length - 1];
    if (data === null) {
      delete cursor[leaf];
    } else if (isPatch && data && typeof data === 'object') {
      cursor[leaf] = { ...(cursor[leaf] && typeof cursor[leaf] === 'object' ? cursor[leaf] : {}), ...data };
    } else {
      cursor[leaf] = data;
    }
    return nextRoot;
  }

  function startRtdbStream() {
    if (_analyticsState.eventSource || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(RTDB_URL);
      es.addEventListener('put', (e) => {
        try {
          const msg = JSON.parse(e.data);
          _analyticsState.rtdbRoot = applyRtdbUpdate(_analyticsState.rtdbRoot, msg.path, msg.data, false);
          renderFromCurrentData();
        } catch (_) {}
      });
      es.addEventListener('patch', (e) => {
        try {
          const msg = JSON.parse(e.data);
          _analyticsState.rtdbRoot = applyRtdbUpdate(_analyticsState.rtdbRoot, msg.path, msg.data, true);
          renderFromCurrentData();
        } catch (_) {}
      });
      es.onerror = () => {
        // Fallback REST refresh handles intermittent disconnects quietly
      };
      _analyticsState.eventSource = es;
    } catch (_) {}
  }

  window.loadSeederLiveAnalytics = async function (forceSlow = false) {
    startRtdbStream();
    const nowMs = Date.now();
    const shouldFetchSlow = forceSlow || nowMs - _analyticsState.lastSlowFetchMs > 5 * 60 * 1000;

    try {
      const rtdbRes = await fetch(RTDB_URL);
      if (rtdbRes.ok) {
        const raw = await rtdbRes.json();
        if (raw && typeof raw === 'object') {
          _analyticsState.rtdbRoot = raw;
        } else if (!_analyticsState.rtdbRoot) {
          _analyticsState.rtdbRoot = {};
        }
      }
    } catch (_) {}

    if (shouldFetchSlow) {
      _analyticsState.quotaExceeded = false;
      let [b, s, u] = await Promise.all([
        fetchSupabaseTable('seeder_device_bindings', 300),
        fetchSupabaseTable('seeder_sessions', 500),
        fetchSupabaseTable('seeder_users', 300),
      ]);
      // Legacy Firestore fallback only if Supabase returned null
      if (b === null || s === null || u === null) {
        const [fbB, fbS, fbU] = await Promise.all([
          b === null ? fetchCollectionDocs('seeder_device_bindings', 200) : Promise.resolve(null),
          s === null ? fetchCollectionDocs('seeder_sessions', 300) : Promise.resolve(null),
          u === null ? fetchCollectionDocs('users', 200) : Promise.resolve(null),
        ]);
        if (b === null && fbB !== null) b = fbB;
        if (s === null && fbS !== null) s = fbS;
        if (u === null && fbU !== null) u = fbU;
      }
      if (b !== null) _analyticsState.cachedBindings = b;
      if (s !== null) _analyticsState.cachedSessions = s;
      if (u !== null) _analyticsState.cachedUsers = u;
      if (b !== null || s !== null || u !== null) {
        _analyticsState.lastSlowFetchMs = nowMs;
      }
    }

    renderFromCurrentData();
  };

  function renderFromCurrentData() {
    const rtdb = _analyticsState.rtdbRoot || {};
    const webStats = rtdb.web_stats || {};
    const appStats = rtdb.app_stats || {};
    const appDevicesMap = rtdb.app_devices || {};
    const webVisitorsMap = rtdb.web_visitors || {};
    const rtdbAccountsMap = rtdb.accounts || {};

    const bindingDocs = _analyticsState.cachedBindings || [];
    const sessionDocs = _analyticsState.cachedSessions || [];
    const userDocs = _analyticsState.cachedUsers || [];

    const todayKey = localDateKey();
    const accountMap = new Map();
    const newAccountsToday = [];

    for (const u of userDocs) {
      if (u && !u.fields) {
        const uid = u.id || '';
        if (!uid) continue;
        const pf = u.profile || {};
        const displayName = pf.displayName || uid;
        const email = pf.email || '';
        const createdIso = pf.createdAt || u.updated_at || '';
        accountMap.set(uid, { displayName, email, createdIso });
        if (isoToLocalDateKey(createdIso) === todayKey) {
          newAccountsToday.push({
            type: 'account',
            title: displayName,
            sub: email || uid,
            time: createdIso,
          });
        }
        continue;
      }
      const uid = u.name.split('/').pop();
      const f = u.fields || {};
      const pf = f.profile?.mapValue?.fields || {};
      const displayName = fsGetString(pf, 'displayName', '') || uid;
      const email = fsGetString(pf, 'email', '');
      const createdIso = u.createTime || fsGetString(pf, 'createdAt', '') || fsGetString(f, 'lastLoginAt', '');
      accountMap.set(uid, { displayName, email, createdIso });
      if (isoToLocalDateKey(createdIso) === todayKey) {
        newAccountsToday.push({
          type: 'account',
          title: displayName,
          sub: email || uid,
          time: createdIso,
        });
      }
    }

    Object.values(rtdbAccountsMap).forEach((acct) => {
      if (!acct || typeof acct !== 'object') return;
      const uid = acct.userId || '';
      if (!uid) return;
      const displayName = acct.displayName || uid;
      const email = acct.email || '';
      const firstDate = acct.firstSeenDate || isoToLocalDateKey(acct.firstSeenAt || '');
      if (!accountMap.has(uid)) {
        accountMap.set(uid, { displayName, email, createdIso: acct.firstSeenAt || acct.lastSeenAt || '' });
        if (firstDate === todayKey) {
          newAccountsToday.push({
            type: 'account',
            title: displayName,
            sub: email || uid,
            time: acct.firstSeenAt || acct.lastSeenAt || '',
          });
        }
      }
    });

    const deviceMap = new Map();
    const upsertDevice = (id, data) => {
      if (!id) return;
      const existing = deviceMap.get(id) || {};
      deviceMap.set(id, {
        deviceId: id,
        deviceLabel: data.deviceLabel || existing.deviceLabel || 'Android Phone',
        androidVersion: data.androidVersion || existing.androidVersion || '',
        appVersion: data.appVersion || existing.appVersion || '',
        buildNumber: data.buildNumber || existing.buildNumber || 0,
        installState: data.installState || existing.installState || '',
        authState: data.authState || existing.authState || 'signed_in',
        userId: data.userId || existing.userId || '',
        userName: data.userName || existing.userName || 'Listener',
        userEmail: data.userEmail || existing.userEmail || '',
        isOnline: data.isOnline !== undefined ? data.isOnline : (existing.isOnline || false),
        isPlaying: data.isPlaying !== undefined ? data.isPlaying : (existing.isPlaying || false),
        currentTrackTitle: data.currentTrackTitle || existing.currentTrackTitle || '',
        currentTrackArtist: data.currentTrackArtist || existing.currentTrackArtist || '',
        openCount: data.openCount || existing.openCount || 1,
        firstSeenDate: data.firstSeenDate || existing.firstSeenDate || '',
        firstSeenAt: existing.firstSeenAt && data.firstSeenAt
          ? (existing.firstSeenAt < data.firstSeenAt ? existing.firstSeenAt : data.firstSeenAt)
          : (data.firstSeenAt || existing.firstSeenAt || ''),
        lastBackgroundAliveAt: existing.lastBackgroundAliveAt && data.lastBackgroundAliveAt
          ? (existing.lastBackgroundAliveAt > data.lastBackgroundAliveAt ? existing.lastBackgroundAliveAt : data.lastBackgroundAliveAt)
          : (data.lastBackgroundAliveAt || existing.lastBackgroundAliveAt || ''),
        lastSeenAt: existing.lastSeenAt && data.lastSeenAt
          ? (existing.lastSeenAt > data.lastSeenAt ? existing.lastSeenAt : data.lastSeenAt)
          : (data.lastSeenAt || existing.lastSeenAt || ''),
      });
    };

    for (const doc of sessionDocs) {
      if (doc && !doc.fields) {
        if ((doc.platform || '') !== 'android') continue;
        const devId = doc.device_id || '';
        const userId = doc.user_id || '';
        const uInfo = accountMap.get(userId) || {};
        const inferredEmail = userId.startsWith('google:') ? userId.slice(7) : (uInfo.email || '');
        const devName = doc.device_name || 'Android Phone';
        upsertDevice(devId, {
          deviceLabel: devName === 'localhost' ? 'Android Phone' : devName,
          userId,
          userName: uInfo.displayName || (inferredEmail ? inferredEmail.split('@')[0] : 'Listener'),
          userEmail: inferredEmail,
          authState: 'signed_in',
          firstSeenAt: doc.created_at || '',
          lastSeenAt: doc.last_active || '',
        });
        continue;
      }
      const f = doc.fields || {};
      if (fsGetString(f, 'platform', '') !== 'android') continue;
      const devId = fsGetString(f, 'deviceId', '');
      const userId = fsGetString(f, 'userId', '');
      const uInfo = accountMap.get(userId) || {};
      const inferredEmail = userId.startsWith('google:') ? userId.slice(7) : (uInfo.email || '');
      const devName = fsGetString(f, 'deviceName', 'Android Phone');
      upsertDevice(devId, {
        deviceLabel: devName === 'localhost' ? 'Android Phone' : devName,
        userId,
        userName: uInfo.displayName || (inferredEmail ? inferredEmail.split('@')[0] : 'Listener'),
        userEmail: inferredEmail,
        authState: 'signed_in',
        firstSeenAt: fsGetString(f, 'createdAt', ''),
        lastSeenAt: fsGetString(f, 'lastActive', ''),
      });
    }

    for (const doc of bindingDocs) {
      if (doc && !doc.fields) {
        const devId = doc.device_id || '';
        upsertDevice(devId, {
          userId: doc.user_id || '',
          userName: doc.display_name || 'Listener',
          userEmail: doc.email || '',
          authState: doc.active !== false ? 'signed_in' : 'guest',
          firstSeenAt: doc.updated_at || '',
          lastSeenAt: doc.updated_at || '',
        });
        continue;
      }
      const f = doc.fields || {};
      const devId = fsGetString(f, 'deviceId', doc.name.split('/').pop());
      upsertDevice(devId, {
        userId: fsGetString(f, 'userId', ''),
        userName: fsGetString(f, 'displayName', 'Listener'),
        userEmail: fsGetString(f, 'email', ''),
        authState: fsGetBool(f, 'active', true) ? 'signed_in' : 'guest',
        firstSeenAt: doc.createTime || fsGetString(f, 'updatedAt', ''),
        lastSeenAt: fsGetString(f, 'updatedAt', ''),
      });
    }

    Object.entries(appDevicesMap).forEach(([key, d]) => {
      if (!d || typeof d !== 'object') return;
      const devId = d.deviceId || key;
      upsertDevice(devId, {
        deviceLabel: d.deviceLabel || d.model || 'Android Phone',
        androidVersion: d.androidVersion || '',
        appVersion: d.appVersion || '',
        buildNumber: Number(d.buildNumber || 0),
        installState: d.installState || 'installed',
        authState: d.authState || 'guest',
        userId: d.userId || '',
        userName: d.userName || 'Guest Listener',
        userEmail: d.userEmail || '',
        isOnline: !!d.isOnline,
        isPlaying: !!d.isPlaying,
        currentTrackTitle: d.currentTrackTitle || '',
        currentTrackArtist: d.currentTrackArtist || '',
        openCount: Number(d.openCount || 1),
        firstSeenDate: d.firstSeenDate || '',
        firstSeenAt: d.firstSeenAt || '',
        lastBackgroundAliveAt: d.lastBackgroundAliveAt || '',
        lastSeenAt: d.lastSeenAt || '',
      });
    });

    const devices = Array.from(deviceMap.values()).map((d) => {
      const isLiveNow = isRecentlyOnline(d.isOnline, d.lastSeenAt, 110000);
      const computedStatus = isLiveNow ? 'installed' : getDeviceInstallStatus(d);
      return { ...d, isLiveNow, computedStatus };
    });
    devices.sort((a, b) => {
      if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
      return String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''));
    });

    const visitors = Object.entries(webVisitorsMap)
      .filter(([, v]) => v && typeof v === 'object')
      .map(([key, v]) => {
        const lastSeenAt = v.lastSeenAt || '';
        return {
          visitorId: v.visitorId || key,
          pageView: v.pageView || 'web-player',
          deviceType: v.deviceType || 'desktop',
          os: v.os || 'Unknown',
          browser: v.browser || 'Browser',
          screenSize: v.screenSize || '',
          timezone: v.timezone || '',
          userName: v.userName || '',
          userEmail: v.userEmail || '',
          apkDownloaded: !!v.apkDownloaded,
          apkClickCount: Number(v.apkClickCount || 0),
          openCount: Number(v.openCount || 1),
          firstSeenDate: v.firstSeenDate || '',
          firstSeenAt: v.firstSeenAt || '',
          lastSeenAt,
          isLiveNow: isRecentlyOnline(!!v.isOnline, lastSeenAt, 95000),
        };
      });
    visitors.sort((a, b) => {
      if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
      return String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''));
    });

    _analyticsState.devices = devices;
    _analyticsState.visitors = visitors;

    const utcKey = new Date().toISOString().slice(0, 10);
    const num = (obj, k, fb = 0) => (obj && obj[k] !== undefined ? Number(obj[k]) : fb);
    const totalWebOpens = num(webStats, 'totalOpens', visitors.reduce((s, v) => s + (v.openCount || 1), 0));
    const uniqueWebVisitors = num(webStats, 'uniqueVisitors', visitors.length);
    const todayWebOpens = num(webStats, `daily_${todayKey}`, num(webStats, `daily_${utcKey}`, 0));
    const todayNewWebVisitors = num(
      webStats,
      `dailyNewVisitors_${todayKey}`,
      visitors.filter((v) => (v.firstSeenDate || isoToLocalDateKey(v.firstSeenAt)) === todayKey).length
    );
    const mobileWebOpens = num(webStats, 'mobileWebOpens', 0);
    const desktopWebOpens = num(webStats, 'desktopOpens', 0);
    const apkClicks = num(
      webStats,
      'apkDownloadClicks',
      visitors.reduce((s, v) => s + (v.apkClickCount || (v.apkDownloaded ? 1 : 0)), 0)
    );
    const todayApkClicks = num(webStats, `dailyApkClicks_${todayKey}`, 0);

    const totalAppOpens = num(appStats, 'totalAppOpens', devices.reduce((s, d) => s + (d.openCount || 1), 0));
    const todayAppOpens = num(appStats, `dailyOpens_${todayKey}`, 0);
    const newInstallsTodayList = devices.filter(
      (d) => (d.firstSeenDate || isoToLocalDateKey(d.firstSeenAt)) === todayKey
    );
    const todayNewInstalls = Math.max(
      num(appStats, `dailyNewInstalls_${todayKey}`, 0),
      newInstallsTodayList.length
    );
    const newWebVisitorsTodayList = visitors.filter(
      (v) => (v.firstSeenDate || isoToLocalDateKey(v.firstSeenAt)) === todayKey
    );

    const liveApps = devices.filter((d) => d.isLiveNow).length;
    const liveWeb = visitors.filter((v) => v.isLiveNow).length;
    const activeInstalledCount = devices.filter((d) => d.computedStatus === 'installed').length;
    const deletedCount = devices.filter((d) => d.computedStatus === 'deleted').length;
    const signedInstalls = devices.filter((d) => !!d.userEmail || d.authState === 'signed_in').length;
    const accountTotal = Math.max(accountMap.size, userDocs.length);

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.innerText = text;
    };

    setText('seeder-stat-web-opens', String(totalWebOpens));
    setText('seeder-stat-web-sub', `${uniqueWebVisitors} unique · ${todayWebOpens} today`);
    setText('seeder-stat-live-now', String(liveApps + liveWeb));
    setText('seeder-stat-live-sub', `${liveApps} app live · ${liveWeb} web live`);
    setText('seeder-stat-installs', String(activeInstalledCount));
    setText('seeder-stat-deleted', String(deletedCount));
    setText('seeder-stat-installs-sub', `${devices.length} total · ${signedInstalls} signed-in`);
    setText('seeder-stat-apk-clicks', String(apkClicks));
    setText('seeder-stat-accounts-sub', `${todayApkClicks} today · ${accountTotal} accounts`);

    setText('seeder-web-today', String(totalWebOpens));
    setText('seeder-web-unique', String(uniqueWebVisitors));
    setText('seeder-web-mobile', `${mobileWebOpens} / ${desktopWebOpens}`);
    setText('seeder-app-installed-active', String(activeInstalledCount));
    setText('seeder-app-deleted-count', String(deletedCount));
    setText('seeder-app-total-opens', String(totalAppOpens));

    setText('seeder-today-date-label', todayKey);
    setText('seeder-new-web-loads-today', String(todayWebOpens));
    setText('seeder-new-web-visitors-today', String(Math.max(todayNewWebVisitors, newWebVisitorsTodayList.length)));
    setText('seeder-new-apk-clicks-today', String(todayApkClicks));
    setText('seeder-new-installs-today', String(todayNewInstalls));
    setText('seeder-app-opens-today', String(todayAppOpens));
    setText('seeder-new-accounts-today', String(newAccountsToday.length));

    const newTodayItems = [
      ...newInstallsTodayList.map((d) => ({
        kind: '📱 New App Install',
        badgeColor: 'rgba(251,191,36,0.18)',
        badgeText: '#FBBF24',
        title: `${d.deviceLabel}${d.appVersion ? ` · v${d.appVersion}` : ''}`,
        sub: `${d.userName || 'Guest'}${d.userEmail ? ` (${d.userEmail})` : ''}`,
        time: d.firstSeenAt,
      })),
      ...newAccountsToday.map((a) => ({
        kind: '👤 New Account',
        badgeColor: 'rgba(52,211,153,0.18)',
        badgeText: '#34d399',
        title: a.title,
        sub: a.sub,
        time: a.time,
      })),
      ...newWebVisitorsTodayList.map((v) => ({
        kind: '🌐 New Web Visitor',
        badgeColor: 'rgba(56,189,248,0.18)',
        badgeText: '#38bdf8',
        title: `${v.os} · ${v.browser} (${pageLabel(v.pageView)})`,
        sub: v.userName || v.userEmail || `Screen ${v.screenSize}${v.apkDownloaded ? ' · APK Clicked' : ''}`,
        time: v.firstSeenAt,
      })),
    ].sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));

    setText('seeder-today-total-pill', `${newTodayItems.length} New Today`);
    const newTodayListEl = document.getElementById('seeder-new-users-today-list');
    if (newTodayListEl) {
      if (newTodayItems.length === 0) {
        newTodayListEl.innerHTML = `<div style="color:#98A2B3;font-size:0.85rem;padding:8px 0;">No new installs, web visitors, or accounts recorded yet for ${todayKey}.</div>`;
      } else {
        newTodayListEl.innerHTML = newTodayItems.map((it) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:9px 12px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;background:${it.badgeColor};color:${it.badgeText};">${it.kind}</span>
              <strong style="color:#fff;font-size:0.84rem;">${escapeHtml(it.title)}</strong>
              <span style="color:#94a3b8;font-size:0.78rem;">${escapeHtml(it.sub)}</span>
            </div>
            <span style="color:#64748b;font-size:0.72rem;">${escapeHtml(relativeTimeStr(it.time))}</span>
          </div>
        `).join('');
      }
    }

    setText(
      'seeder-analytics-updated',
      `Live Realtime Database synced at ${new Date().toLocaleTimeString()} · ${activeInstalledCount} installed, ${deletedCount} inactive/deleted (>7d), ${visitors.length} web visitors`
    );

    const badge = document.getElementById('seeder-live-badge');
    if (badge && _analyticsState.liveEnabled) {
      badge.innerText = '● LIVE REAL-TIME';
      badge.style.background = 'rgba(52,211,153,0.16)';
      badge.style.color = '#34d399';
    }

    window.renderSeederAnalyticsLists();
  }

  function ensureLivePollTimer() {
    if (_analyticsState.pollTimer) return;
    _analyticsState.pollTimer = setInterval(() => {
      if (!_analyticsState.liveEnabled) return;
      if (document.visibilityState === 'hidden') return;
      const tab = document.getElementById('tab-seeder');
      if (!tab || !tab.classList.contains('active')) return;
      // Re-evaluate relative timestamps & live timeouts smoothly
      renderFromCurrentData();
    }, 15000);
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

  async function loadThemeConfig() {
    const pill = document.getElementById('seeder-xmas-status-pill');
    const xmasSel = document.getElementById('seeder-xmas-enabled');
    const smartSel = document.getElementById('seeder-smart-notifs-enabled');
    const titleEl = document.getElementById('seeder-xmas-title');
    const bodyEl = document.getElementById('seeder-xmas-body');
    const dateEl = document.getElementById('seeder-xmas-date');
    const timeEl = document.getElementById('seeder-xmas-time');
    if (!pill || !xmasSel) return;

    try {
      const res = await fetch(`${FS_BASE}/seeder_config/theme`);
      if (res.ok) {
        const doc = await res.json();
        const f = doc.fields || {};
        const xmasOn = f.christmasEnabled?.booleanValue !== false;
        const smartOn = f.smartNotifsEnabled?.booleanValue !== false;
        xmasSel.value = xmasOn ? 'true' : 'false';
        if (smartSel) smartSel.value = smartOn ? 'true' : 'false';
        if (titleEl && f.xmasTitle?.stringValue) titleEl.value = f.xmasTitle.stringValue;
        if (bodyEl && f.xmasBody?.stringValue) bodyEl.value = f.xmasBody.stringValue;
        if (dateEl && f.xmasScheduleDate?.stringValue) dateEl.value = f.xmasScheduleDate.stringValue;
        if (timeEl && f.xmasScheduleTime?.stringValue) timeEl.value = f.xmasScheduleTime.stringValue;

        pill.innerText = xmasOn ? '🎄 Christmas Active' : '🌑 Removed (Normal Dark + Yellow)';
        pill.style.background = xmasOn ? 'rgba(52,211,153,0.18)' : 'rgba(239,68,68,0.18)';
        pill.style.color = xmasOn ? '#6ee7b7' : '#f87171';
        return;
      }
    } catch (_) {}

    pill.innerText = '🎄 Default Holiday Schedule';
  }

  async function publishThemeDoc(xmasEnabled) {
    const smartSel = document.getElementById('seeder-smart-notifs-enabled');
    const titleEl = document.getElementById('seeder-xmas-title');
    const bodyEl = document.getElementById('seeder-xmas-body');
    const dateEl = document.getElementById('seeder-xmas-date');
    const timeEl = document.getElementById('seeder-xmas-time');
    const xmasSel = document.getElementById('seeder-xmas-enabled');
    if (xmasSel) xmasSel.value = xmasEnabled ? 'true' : 'false';

    const smartOn = smartSel ? smartSel.value !== 'false' : true;
    const xmasTitle = (titleEl?.value || '').trim() || '🎄 Happy Xmas from Seeder!';
    const xmasBody =
      (bodyEl?.value || '').trim() ||
      'Wishing you a joyful Christmas! Tap to play your favorite tracks & festive mixes.';
    const xmasScheduleDate = (dateEl?.value || '').trim() || '2026-12-25';
    const xmasScheduleTime = (timeEl?.value || '').trim() || '00:00';

    try {
      const res = await fetch(`${FS_BASE}/seeder_config/theme`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            christmasEnabled: { booleanValue: !!xmasEnabled },
            smartNotifsEnabled: { booleanValue: !!smartOn },
            xmasTitle: fsString(xmasTitle),
            xmasBody: fsString(xmasBody),
            xmasScheduleDate: fsString(xmasScheduleDate),
            xmasScheduleTime: fsString(xmasScheduleTime),
            updatedAt: fsString(new Date().toISOString()),
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await loadThemeConfig();
      notify(
        xmasEnabled
          ? 'Christmas theme enabled live on Seeder!'
          : 'Christmas theme removed live — apps revert to normal theme!',
        'success'
      );
    } catch (err) {
      notify(`Failed to update theme config: ${err.message}`, 'error');
    }
  }

  window.saveSeederThemeConfig = function () {
    const xmasSel = document.getElementById('seeder-xmas-enabled');
    const enabled = xmasSel ? xmasSel.value === 'true' : true;
    publishThemeDoc(enabled);
  };

  window.setSeederChristmasEnabled = function (enabled) {
    publishThemeDoc(!!enabled);
  };

  window.filterSeederSection = function (section) {
    document.querySelectorAll('#seeder-section-pills .seeder-sec-pill').forEach((btn) => {
      const active = btn.getAttribute('data-sec') === section;
      btn.style.background = active ? '#FBBF24' : 'rgba(255,255,255,0.06)';
      btn.style.color = active ? '#0A0A0C' : '#cbd5e1';
      btn.style.border = active ? 'none' : '1px solid rgba(255,255,255,0.1)';
    });
    document.querySelectorAll('#tab-seeder .seeder-section-block').forEach((el) => {
      const sec = el.getAttribute('data-section');
      el.style.display = section === 'all' || sec === section ? '' : 'none';
    });
  };

  window.setXmasPresetMidnight = function () {
    const dateEl = document.getElementById('seeder-xmas-date');
    const timeEl = document.getElementById('seeder-xmas-time');
    if (dateEl) dateEl.value = `${new Date().getFullYear()}-12-25`;
    if (timeEl) timeEl.value = '00:00';
  };

  window.setXmasPresetNextMinute = function () {
    const target = new Date(Date.now() + 2 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const dateEl = document.getElementById('seeder-xmas-date');
    const timeEl = document.getElementById('seeder-xmas-time');
    if (dateEl) {
      dateEl.value = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
    }
    if (timeEl) {
      timeEl.value = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
    }
  };

  window.loadSeederAdmin = async function () {
    ensureLivePollTimer();
    await Promise.all([
      window.loadSeederLiveAnalytics(),
      loadThemeConfig(),
      loadUpdateConfig(),
      loadFeedback(),
      loadNotifications(),
    ]);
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
