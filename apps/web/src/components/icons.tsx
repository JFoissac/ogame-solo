import type { JSX } from 'react';
import type { SVGProps } from 'react';

export type IconName =
  | 'today'
  | 'empire'
  | 'resources'
  | 'buildings'
  | 'research'
  | 'shipyard'
  | 'fleet'
  | 'galaxy'
  | 'reports'
  | 'diplomacy'
  | 'settings'
  | 'menu'
  | 'metal'
  | 'crystal'
  | 'deuterium'
  | 'energy'
  | 'tokens'
  | 'alert';

const paths: Record<IconName, string> = {
  today: 'M4 5h16v15H4zM8 3v4M16 3v4M4 10h16M9 14h2v2H9z',
  empire: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM12 8v6',
  resources: 'M4 19h16M6 19V9l6-4 6 4v10M10 19v-5h4v5',
  buildings: 'M4 20V8l5-3v15M9 20V11l6-3v12M15 20v-6l5-2v8M4 20h16',
  research: 'M9 3h6M10 3v6l-4 9a2 2 0 002 3h8a2 2 0 002-3l-4-9V3M7 15h10',
  shipyard: 'M4 18l7-12 4 7 5-3-3 7-6 3-7-2zM4 18l-1 3 3-1',
  fleet: 'M3 12l18-7-7 18-3-8-8-3z',
  galaxy: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9M12 3c-3 3-4 6-4 9s1 6 4 9',
  reports: 'M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7M9 8h2',
  diplomacy: 'M7 11a3 3 0 100-6 3 3 0 000 6zM17 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 2-5 5-5s5 2 5 5M12 20c0-3 2-5 5-5s5 2 5 5',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-2-2-3-2 1a7 7 0 00-2-1V4h-4v2a7 7 0 00-2 1L7 6 5 9l2 2a7 7 0 000 2l-2 2 2 3 2-1a7 7 0 002 1v2h4v-2a7 7 0 002-1l2 1 2-3-2-2a7 7 0 000-2z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  metal: 'M4 18l4-12h8l4 12zM8 18v2M16 18v2M9 10h6',
  crystal: 'M12 3l6 6-6 12-6-12zM6 9h12M12 3v18',
  deuterium: 'M12 3c3 4 6 7 6 10a6 6 0 11-12 0c0-3 3-6 6-10z',
  energy: 'M13 2L4 14h6l-1 8 9-12h-6z',
  tokens: 'M7 7h10v10H7zM9 9h6v6H9zM12 3v2M12 19v2M3 12h2M19 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  alert: 'M12 3l9 17H3zM12 9v5M12 17v1',
};

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {/* L'engrenage est dessiné une unité à droite du centre du viewBox : on le recentre. */}
      <path d={paths[name]} transform={name === 'settings' ? 'translate(-1 0)' : undefined} />
    </svg>
  );
}
