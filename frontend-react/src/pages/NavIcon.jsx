const icons = {
  board: <>
    <rect x="3" y="3" width="7.4" height="10.8" rx="1.65"/>
    <rect x="3" y="17" width="7.4" height="4" rx="1.5"/>
    <rect x="13.6" y="3" width="7.4" height="5.4" rx="1.65"/>
    <rect x="13.6" y="11.6" width="7.4" height="9.4" rx="1.65"/>
  </>,
  clients: <>
    <path d="M2 21h20M4 21V5.3a2 2 0 0 1 1.6-2l6-1.1A2 2 0 0 1 14 4.15V21m0-13 4.6 1.25A2 2 0 0 1 20 11.2V21"/>
    <path d="M7.5 7h3m-3 4h3M8 21v-5h2v5m7-8v.1m0 3.4v.1"/>
  </>,
  payroll: <>
    <path d="M4.5 20.9V5a2.25 2.25 0 0 1 2.25-2.25h10.5A2.25 2.25 0 0 1 19.5 5v15.9L17 19l-2.5 1.9L12 19l-2.5 1.9L7 19Z"/>
    <path d="m8.9 6.7 3.1 3.6 3.1-3.6M9 10.4h6m-6 2.8h6m-3-2.8v5.4"/>
  </>,
  todos: <>
    <path d="M8.25 4H6A2 2 0 0 0 4 6v13.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2.25"/>
    <rect x="8.25" y="2.25" width="7.5" height="3.5" rx="1.4"/>
    <path d="m7.5 13.1 2.9 2.9 6.1-6.1"/>
  </>,
  files: <>
    <rect x="3" y="3" width="18" height="18" rx="2.5"/>
    <path d="M3 12h18M9.5 7h5m-5 9h5"/>
  </>,
  home: <>
    <path d="M10.25 4.5c1.3 5.95 2.8 7.45 8.5 8.5-5.7 1.05-7.2 2.55-8.5 8.5C9.2 15.55 7.7 14.05 2 13c5.7-1.05 7.2-2.55 8.25-8.5Z"/>
    <path d="M18.75 2v6.5M15.5 5.25H22"/>
  </>,
  shield: <>
    <path d="M12 2a25 25 0 0 0 8.5 3.3v5.3c0 5.1-3.45 8.95-8.5 11.4-5.05-2.45-8.5-6.3-8.5-11.4V5.3A25 25 0 0 0 12 2Z"/>
    <rect x="8.5" y="10.3" width="7" height="5.4" rx="1.25"/>
    <path d="M10 10.3V9a2 2 0 1 1 4 0v1.3"/>
  </>,
  menu: <path d="M3 5.5h18M3 12h12M3 18.5h18"/>,
  close: <path d="m5 5 14 14M19 5 5 19"/>,
};

export default function NavIcon({ name, ...props }) {
  return <svg width="21" height="21" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" {...props}>
    {icons[name]}
  </svg>;
}
