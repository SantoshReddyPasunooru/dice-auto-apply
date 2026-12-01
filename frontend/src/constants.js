export const FEATURES = [
  {
    key: 'profiles',
    to: '/profiles',
    label: 'Profiles',
    status: 'ready',
    badge: 'Ready',
    blurb: 'Add customers. Finish Core Profile 20/20.',
    action: 'Open',
  },
  {
    key: 'companies',
    to: '/companies',
    label: 'Company apply',
    status: 'ready',
    badge: 'Ready',
    blurb: 'Save a job link for your customers. You will pick people later.',
    action: 'Open',
  },
  {
    key: 'reports',
    to: '/reports',
    label: 'Reports',
    status: 'ready',
    badge: 'Ready',
    blurb: 'A daily report of what got submitted for a customer, with proof screenshots.',
    action: 'Open',
  },
  {
    key: 'dice',
    to: '/dice',
    label: 'Dice apply',
    status: 'coming',
    badge: 'Coming soon',
    phase: 'Coming in Phase 2',
    blurb: 'Easy Apply for a customer. Connection per customer.',
    action: 'See what’s coming',
    placeholder: 'Later you will pick customers, connect Dice, and run Easy Apply from here. You never apply as yourself.',
    primary: 'Start Dice apply',
    helper: 'Not ready yet. Finish a customer Profile first.',
  },
  {
    key: 'linkedin',
    to: '/linkedin',
    label: 'LinkedIn outreach',
    status: 'later',
    badge: 'Coming soon',
    phase: 'Coming later',
    blurb: 'Message recruiters for a customer.',
    action: 'See what’s coming',
    placeholder: 'Message recruiters for a customer.',
    primary: 'Start LinkedIn outreach',
  },
  {
    key: 'linkedin-apply',
    to: '/linkedin-apply',
    label: 'LinkedIn apply',
    status: 'later',
    badge: 'Coming soon',
    phase: 'Coming later',
    blurb: 'Apply on LinkedIn for a customer.',
    action: 'See what’s coming',
    placeholder: 'Apply on LinkedIn for a customer.',
    primary: 'Start LinkedIn apply',
  },
  {
    key: 'handshake',
    to: '/handshake',
    label: 'Handshake',
    status: 'later',
    badge: 'Coming soon',
    phase: 'Coming later',
    blurb: 'Apply on Handshake for a customer.',
    action: 'See what’s coming',
    placeholder: 'Apply on Handshake for a customer.',
    primary: 'Start Handshake apply',
  },
  {
    key: 'gmail',
    to: '/gmail',
    label: 'Gmail',
    status: 'later',
    badge: 'Coming soon',
    phase: 'Coming later',
    blurb: 'Watch replies and interviews.',
    action: 'See what’s coming',
    placeholder: 'Watch replies and interviews.',
    primary: 'Open Gmail monitor',
  },
  {
    key: 'resume-tailor',
    to: '/resume-tailor',
    label: 'Resume tailor',
    status: 'later',
    badge: 'Coming soon',
    phase: 'Coming later',
    blurb: 'Fit a resume to one job.',
    action: 'See what’s coming',
    placeholder: 'Fit a resume to one job.',
    primary: 'Tailor a resume',
  },
];

export const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/dashboard', label: 'Dashboard' },
  ...FEATURES.filter((feature) => feature.status === 'ready').map((feature) => ({ to: feature.to, label: feature.label })),
];

export const UPCOMING_FEATURE_LINKS = FEATURES
  .filter((feature) => feature.status !== 'ready')
  .map((feature) => ({ to: feature.to, label: feature.label }));

export const LEGACY_LINKS = [
  { to: '/legacy', label: 'Legacy home', end: true },
  { to: '/legacy/profile', label: 'Legacy profile' },
  { to: '/legacy/dice', label: 'Legacy Dice' },
  { to: '/legacy/companies', label: 'Legacy companies' },
  { to: '/legacy/flow', label: 'Record apply' },
  { to: '/legacy/gmail', label: 'Legacy Gmail' },
  { to: '/legacy/linkedin', label: 'Legacy LinkedIn outreach' },
  { to: '/legacy/linkedin-apply', label: 'Legacy LinkedIn apply' },
  { to: '/legacy/handshake', label: 'Legacy Handshake' },
  { to: '/legacy/resume-tailor', label: 'Legacy resume tailor' },
];

export const LEVELS = [
  ['staff', 'Staff'],
  ['lead', 'Lead'],
  ['architect', 'Architect'],
];

export const DEFAULT_LEVELS = [];

export const FEATURE_LABELS = {
  gmail_monitor: 'Gmail Monitor',
  linkedin_outreach: 'LinkedIn Outreach',
  linkedin_apply: 'LinkedIn Job Apply',
  dice_apply: 'Dice Apply',
  handshake_apply: 'Handshake Apply',
  companies_apply: 'Companies Apply',
};
