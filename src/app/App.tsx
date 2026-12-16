import { ConfirmProvider, ToastProvider } from '@/ui';
import { UpdatePrompt } from '@/pwa/UpdatePrompt';
import { Header } from './Header';
import { SplitLayout } from './SplitLayout';
import { SplitProvider } from './SplitProvider';
import { VersionBadge } from './VersionBadge';
import { RouteView } from './routes';
import { isFullScreenRoute } from './route';
import { useRoute } from './useRoute';

export default function App() {
  const route = useRoute();
  const fullScreen = isFullScreenRoute(route);

  return (
    <ToastProvider>
      <ConfirmProvider>
        <SplitProvider>
          <div
            className="flex h-dvh flex-col overflow-hidden bg-paper text-ink pl-safe pr-safe"
          >
            {!fullScreen && <Header active={route.name} />}
            <UpdatePrompt belowHeader={!fullScreen} />
            <SplitLayout>
              {/* Keyed by route name so a screen remounts when you switch
                  tabs, but not when only its sub-path or query changes. */}
              <div key={route.name} className="flex min-h-0 flex-1 flex-col">
                <RouteView route={route} />
              </div>
            </SplitLayout>
            <VersionBadge />
          </div>
        </SplitProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
