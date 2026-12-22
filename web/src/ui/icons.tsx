const PATHS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  bills: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5',
  flats: 'M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18M9 7.5h1.5M13.500 7.500H15M9 12h1.500M13.500 12H15M10 21v-4.500h4V21',
  phone: 'M6 3h3l1.500 5-2 1.500a12 12 0 0 0 6 6l1.500-2 5 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4 5.200 2 2 0 0 1 6 3z',
  chat: 'M4 20l1.300-4A8 8 0 1 1 8.200 19z',
  coin: 'M12 5v14M6 13l6 6 6-6',
  settings: 'M4 7h8M18 7h2M4 17h2M12 17h8M12.500 7a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0M6.500 17a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0',
  back: 'M20 12H5M11 5.500L4.500 12l6.500 6.500',
  close: 'M6 6l12 12M18 6L6 18',
  list: 'M4 7h16M4 12h16M4 17h10',
  tick: 'M5 12.500l4.500 4.500L19 7.500',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
};

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
