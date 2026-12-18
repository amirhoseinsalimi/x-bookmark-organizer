interface PopupStateResponse {
  ok?: boolean;
  activeJob?: 'capture' | 'removal' | null;
  extensionVersion?: string | null;
  xTab?: {
    available: boolean;
    onBookmarksPage: boolean;
    account: { accountId: string; username: string; displayName: string } | null;
  };
}

const extApi: typeof chrome =
  (globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome;

const extVersionEl = document.getElementById('ext-version');
const jobPillEl = document.getElementById('job-pill');
const xStatusLineEl = document.getElementById('x-status-line');
const btnOpenOrganizer = document.getElementById('btn-open-organizer') as HTMLButtonElement | null;
const btnQuickSync = document.getElementById('btn-quick-sync') as HTMLButtonElement | null;
const btnRefetchAll = document.getElementById('btn-refetch-all') as HTMLButtonElement | null;
const btnStopJob = document.getElementById('btn-stop-job') as HTMLButtonElement | null;
const feedbackEl = document.getElementById('feedback-msg');

function setFeedback(message: string): void {
  if (feedbackEl) {
    feedbackEl.textContent = message;
  }
}

async function ensureXHostPermission(): Promise<boolean> {
  if (!extApi.permissions?.contains || !extApi.permissions?.request) {
    return true;
  }
  try {
    const granted = await extApi.permissions.contains({ origins: ['https://x.com/*'] });
    if (granted) return true;
    return await extApi.permissions.request({ origins: ['https://x.com/*'] });
  } catch {
    return true;
  }
}

function renderStatus(res: PopupStateResponse): void {
  const activeJob = res.activeJob ?? null;
  const isBusy = activeJob !== null;

  if (jobPillEl) {
    if (activeJob === 'capture') {
      jobPillEl.textContent = 'Syncing…';
      jobPillEl.className = 'status-pill status-pill-active';
    } else if (activeJob === 'removal') {
      jobPillEl.textContent = 'Removing…';
      jobPillEl.className = 'status-pill status-pill-active';
    } else {
      jobPillEl.textContent = 'Ready';
      jobPillEl.className = 'status-pill';
    }
  }

  if (xStatusLineEl) {
    if (activeJob === 'capture') {
      xStatusLineEl.textContent = 'Syncing bookmarks from X. You can stop anytime without losing saved progress.';
    } else if (activeJob === 'removal') {
      xStatusLineEl.textContent = 'Removing staged bookmarks on X at a safe pace.';
    } else if (res.xTab?.onBookmarksPage) {
      const handle = res.xTab.account?.username ? ` (@${res.xTab.account.username})` : '';
      xStatusLineEl.textContent = `X Bookmarks tab detected${handle}. Ready to sync.`;
    } else if (res.xTab?.available) {
      xStatusLineEl.textContent = 'X is open. Syncing will open your X Bookmarks tab automatically.';
    } else {
      xStatusLineEl.textContent = 'Syncing and removal open X automatically when needed.';
    }
  }

  if (btnQuickSync) btnQuickSync.hidden = isBusy;
  if (btnRefetchAll) btnRefetchAll.hidden = isBusy;
  if (btnStopJob) btnStopJob.hidden = !isBusy;
}

async function refresh(): Promise<void> {
  try {
    const res = (await extApi.runtime.sendMessage({ type: 'POPUP_GET_STATE' })) as
      | PopupStateResponse
      | undefined;
    if (res?.ok) {
      renderStatus(res);
    }
  } catch {
    setFeedback('Could not reach background service worker.');
  }
}

btnOpenOrganizer?.addEventListener('click', () => {
  void extApi.runtime.sendMessage({ type: 'POPUP_OPEN_ORGANIZER' }).then(() => {
    window.close();
  });
});

async function triggerSync(mode: 'quick_sync' | 'refetch_all', label: string): Promise<void> {
  const allowed = await ensureXHostPermission();
  if (!allowed) {
    setFeedback('Allow access to x.com when prompted to sync bookmarks.');
    return;
  }
  const res = (await extApi.runtime.sendMessage({
    type: 'POPUP_TRIGGER_SYNC',
    mode,
  })) as { ok?: boolean; code?: string } | undefined;
  if (res?.ok) {
    window.close();
  } else {
    setFeedback(
      res?.code === 'JOB_IN_PROGRESS'
        ? 'A sync or removal task is already running.'
        : `Could not start ${label}.`,
    );
  }
}

btnQuickSync?.addEventListener('click', () => {
  void triggerSync('quick_sync', 'Quick Sync');
});

btnRefetchAll?.addEventListener('click', () => {
  void triggerSync('refetch_all', 'Refetch All');
});

btnStopJob?.addEventListener('click', () => {
  void extApi.runtime.sendMessage({ type: 'POPUP_STOP_JOB' }).then(() => {
    setFeedback('Stopping active task…');
    void refresh();
  });
});

if (extVersionEl) {
  const manifestVersion = extApi.runtime.getManifest?.().version;
  if (manifestVersion) {
    extVersionEl.textContent = `v${manifestVersion}`;
  }
}

void refresh();
