import { IconButton, LogoMark, PillNav, SidebarIcon } from '@/ui';
import { useSplit } from './splitContext';
import { buildHash, ROUTE_LABELS, ROUTE_NAMES, type RouteName } from './route';
import { useDefaultPage } from './useRoute';

const NAV_ITEMS = ROUTE_NAMES.map(name => ({ id: name, label: ROUTE_LABELS[name], href: buildHash(name) }));

function Brand() {
  const startPage = useDefaultPage();
  return (
    <a href={buildHash(startPage)} aria-label="Learn Desk home" className="flex min-h-11 items-center gap-2.5 no-underline">
      <div className="flex size-9 items-center justify-center rounded-[9px] border border-rule bg-card">
        <LogoMark />
      </div>
      <span className="font-serif text-[20px] font-semibold text-ink">Learn Desk</span>
    </a>
  );
}

// Landscape (Main.dc.html): one row with the brand, the centered pill nav
// and the sidebar button. Portrait (PortraitStudy.dc.html): brand and
// sidebar button on top, the nav in a second row that scrolls sideways.
export function Header({ active }: { active: RouteName }) {
  const { sidebarOpen, toggleSidebar } = useSplit();

  const sidebarButton = (
    <IconButton
      label={sidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
      aria-pressed={sidebarOpen}
      variant={sidebarOpen ? 'active' : 'outline'}
      icon={<SidebarIcon filled={sidebarOpen} />}
      onClick={toggleSidebar}
    />
  );

  return (
    <header
      className="flex flex-none border-b border-rule bg-card landscape:items-center landscape:gap-4 landscape:px-6 landscape:pb-3 portrait:flex-col portrait:gap-2.5 portrait:px-5 portrait:pb-2.5"
      style={{ paddingTop: 'max(24px, env(safe-area-inset-top, 0px))' }}
    >
      <div className="flex items-center landscape:w-[170px] landscape:flex-none">
        <Brand />
        <div className="ml-auto landscape:hidden">{sidebarButton}</div>
      </div>
      <PillNav
        items={NAV_ITEMS}
        activeId={active}
        scroll
        className="landscape:flex landscape:flex-1 landscape:justify-center"
      />
      <div className="flex w-[170px] flex-none justify-end portrait:hidden">{sidebarButton}</div>
    </header>
  );
}
