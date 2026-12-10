import type { BookmarkRepository, XBridgeClient } from '@xbm/shared';
import { ChromeExtensionBridgeClient } from './bridge/extension-bridge-client.ts';
import { AppShellLayout } from './components/layout/AppShellLayout.tsx';
import { WorkspaceProvider } from './state/workspace-context.tsx';

const defaultBridge = new ChromeExtensionBridgeClient();

export interface AppProps {
  repository?: BookmarkRepository;
  bridge?: XBridgeClient;
}

export function App({ repository, bridge = defaultBridge }: AppProps) {
  return (
    <WorkspaceProvider
      {...(repository ? { repository } : {})}
      bridge={bridge}
    >
      <AppShellLayout />
    </WorkspaceProvider>
  );
}
