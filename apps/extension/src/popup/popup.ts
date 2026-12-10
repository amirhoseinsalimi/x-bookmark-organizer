import { MAX_PROPOSAL_PREVIEWS } from '@xbm/shared';
import type { ExtensionSessionState } from '../background/session-store.ts';

const extVersionEl = document.getElementById('ext-version');
const pairingTokenEl = document.getElementById('pairing-token');
const btnCopyToken = document.getElementById('btn-copy-token') as HTMLButtonElement | null;
const btnRotateToken = document.getElementById('btn-rotate-token') as HTMLButtonElement | null;
const proposalSection = document.getElementById('proposal-section');
const proposalSummaryEl = document.getElementById('proposal-summary');
const proposalPreviewsEl = document.getElementById('proposal-previews');
const btnRejectProposal = document.getElementById('btn-reject-proposal') as HTMLButtonElement | null;
const btnConfirmProposal = document.getElementById('btn-confirm-proposal') as HTMLButtonElement | null;
const feedbackEl = document.getElementById('feedback-msg');
const isStandaloneWindow = new URLSearchParams(window.location.search).get('confirm') === '1';

let currentState: ExtensionSessionState | null = null;

function setFeedback(message: string): void {
  if (feedbackEl) {
    feedbackEl.textContent = message;
  }
}

function renderState(state: ExtensionSessionState): void {
  currentState = state;
  if (pairingTokenEl) pairingTokenEl.textContent = state.pairingToken;

  const proposal = state.pendingProposal;
  if (proposalSection) {
    proposalSection.hidden = !proposal;
  }
  if (proposal && proposalSummaryEl && proposalPreviewsEl) {
    const count = proposal.items.length;
    proposalSummaryEl.textContent = `Remove ${count} ${count === 1 ? 'bookmark' : 'bookmarks'} from X?`;
    while (proposalPreviewsEl.firstChild) {
      proposalPreviewsEl.removeChild(proposalPreviewsEl.firstChild);
    }
    for (const item of proposal.items.slice(0, MAX_PROPOSAL_PREVIEWS)) {
      const li = document.createElement('li');
      li.textContent = `@${item.username}: ${item.previewText || '(no text)'}`;
      proposalPreviewsEl.appendChild(li);
    }
    if (proposal.items.length > MAX_PROPOSAL_PREVIEWS) {
      const more = document.createElement('li');
      more.textContent = `…and ${proposal.items.length - MAX_PROPOSAL_PREVIEWS} more.`;
      proposalPreviewsEl.appendChild(more);
    }
    btnRejectProposal?.focus();
  }
}

async function refresh(): Promise<void> {
  const res = (await chrome.runtime.sendMessage({ type: 'POPUP_GET_STATE' })) as {
    ok?: boolean;
    state?: ExtensionSessionState;
  };
  if (res?.ok && res.state) {
    renderState(res.state);
  }
}

btnCopyToken?.addEventListener('click', () => {
  if (!currentState) return;
  void navigator.clipboard.writeText(currentState.pairingToken).then(() => {
    setFeedback('Pairing token copied.');
  });
});

btnRotateToken?.addEventListener('click', () => {
  void chrome.runtime
    .sendMessage({ type: 'POPUP_ROTATE_TOKEN' })
    .then((res: { ok?: boolean; state?: ExtensionSessionState }) => {
      if (res?.ok && res.state) {
        renderState(res.state);
        setFeedback('Token reset. Paste the new token in the app to reconnect.');
      }
    });
});

btnRejectProposal?.addEventListener('click', () => {
  const reqId = currentState?.pendingProposal?.requestId;
  if (!reqId) return;
  void chrome.runtime
    .sendMessage({ type: 'POPUP_REJECT_PROPOSAL', requestId: reqId })
    .then(() => {
      setFeedback('Removal cancelled.');
      void refresh();
      if (isStandaloneWindow) {
        setTimeout(() => window.close(), 350);
      }
    });
});

btnConfirmProposal?.addEventListener('click', () => {
  const reqId = currentState?.pendingProposal?.requestId;
  if (!reqId) return;
  void chrome.runtime
    .sendMessage({ type: 'POPUP_CONFIRM_PROPOSAL', requestId: reqId })
    .then((res: { ok?: boolean; code?: string }) => {
      if (res?.ok) {
        setFeedback('Confirmed. Removing bookmarks on X…');
        if (isStandaloneWindow) {
          setTimeout(() => window.close(), 450);
        }
      } else {
        setFeedback(`Could not confirm removal (${res?.code ?? 'error'}).`);
      }
      void refresh();
    });
});

if (extVersionEl) {
  const manifestVersion = chrome.runtime.getManifest?.().version;
  if (manifestVersion) {
    extVersionEl.textContent = `v${manifestVersion}`;
  }
}

void refresh();
