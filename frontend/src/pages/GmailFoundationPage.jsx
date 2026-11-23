import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';

const badgeTone = {
  authorized: 'connected',
  pending: 'paused',
  paused: 'paused',
  revoked: 'disconnected',
  disabled: 'stopped',
};

export function GmailFoundationPage() {
  const { selectedProfile, selectProfile, customers, refresh, isAdmin } = useProfile();
  const [openEmails, setOpenEmails] = useState(() => selectedProfile?.email ? [selectedProfile.email] : []);
  const [activeEmail, setActiveEmail] = useState(() => selectedProfile?.email || '');
  const [menuOpen, setMenuOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const menuRef = useRef(null);
  const activeEmailRef = useRef(activeEmail);
  const email = activeEmail;
  const activeCustomer = customers.find((person) => person.email === email);
  const visibleTabs = openEmails.filter((address) => customers.some((person) => person.email === address));
  const [gmailProfile, setGmailProfile] = useState(null);
  const state = gmailProfile?.state || 'pending';
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [authorizationUrl, setAuthorizationUrl] = useState('');
  const [linkClicked, setLinkClicked] = useState(false);
  const [testUserAdded, setTestUserAdded] = useState('');
  const [inbox, setInbox] = useState(null);
  const [inboxError, setInboxError] = useState('');
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [recruiters, setRecruiters] = useState(null);
  const [recruiterError, setRecruiterError] = useState('');
  const [extractingRecruiters, setExtractingRecruiters] = useState(false);
  const [mailTab, setMailTab] = useState('direct');

  useEffect(() => {
    activeEmailRef.current = activeEmail;
  }, [activeEmail]);

  useEffect(() => {
    if (!selectedProfile?.email) return;
    setOpenEmails((previous) => previous.includes(selectedProfile.email) ? previous : [...previous, selectedProfile.email]);
    setActiveEmail(selectedProfile.email);
  }, [selectedProfile?.email]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function closeMenu(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, [menuOpen]);

  function openCustomer(address) {
    activeEmailRef.current = address;
    setOpenEmails((previous) => previous.includes(address) ? previous : [...previous, address]);
    setActiveEmail(address);
    selectProfile(address);
    setMenuOpen(false);
    setGmailProfile(null);
    setAuthorizationUrl('');
    setError('');
    setNotice('');
    setLinkClicked(false);
    setBusy('');
    setInbox(null);
    setInboxError('');
    setSyncingInbox(false);
    setRecruiters(null);
    setRecruiterError('');
    setExtractingRecruiters(false);
    setMailTab('direct');
  }

  function closeCustomer(address) {
    if (visibleTabs.length === 1) return;
    const index = visibleTabs.indexOf(address);
    const remaining = visibleTabs.filter((item) => item !== address);
    setOpenEmails((previous) => previous.filter((item) => item !== address));
    if (email === address) openCustomer(remaining[Math.min(index, remaining.length - 1)]);
  }

  async function addCustomer(event) {
    event.preventDefault();
    setAdding(true);
    setError('');
    try {
      const created = await api.post('/api/profiles', { name: newName.trim(), email: newEmail.trim() });
      await refresh();
      setNewName('');
      setNewEmail('');
      openCustomer(created.email);
      setNotice(`${created.name || created.email} was added. Connect their Gmail account below.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAdding(false);
    }
  }

  const loadProfile = useCallback(async () => {
    if (!email) return;
    const [rows, auth] = await Promise.all([
      api.get(`/api/gmail-profiles?email=${encodeURIComponent(email)}`),
      api.get(`/api/gmail-profiles/authorization-url?email=${encodeURIComponent(email)}`),
    ]);
    if (activeEmailRef.current !== email) return;
    setGmailProfile(rows[0] || null);
    setAuthorizationUrl(auth.url || '');
    if (rows[0]?.state === 'authorized') setNotice('');
  }, [email]);

  useEffect(() => {
    loadProfile().catch(() => {});
  }, [loadProfile]);

  useEffect(() => {
    if (!email) return;
    let active = true;
    setInbox(null);
    setInboxError('');
    api.get(`/api/gmail-inbox?email=${encodeURIComponent(email)}`)
      .then((result) => { if (active && activeEmailRef.current === email) setInbox(result); })
      .catch((requestError) => { if (active && activeEmailRef.current === email) setInboxError(requestError.message); });
    return () => { active = false; };
  }, [email]);

  useEffect(() => {
    if (!email || state !== 'authorized') return undefined;
    const timer = window.setInterval(() => {
      if (activeEmailRef.current !== email || syncingInbox) return;
      Promise.all([
        api.get(`/api/gmail-inbox?email=${encodeURIComponent(email)}`),
        api.get(`/api/gmail-recruiters?email=${encodeURIComponent(email)}`),
      ]).then(([inboxResult, recruiterResult]) => {
        if (activeEmailRef.current !== email) return;
        setInbox(inboxResult);
        setRecruiters(recruiterResult);
      }).catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [email, state, syncingInbox]);

  useEffect(() => {
    if (!email) return;
    let active = true;
    setRecruiters(null);
    setRecruiterError('');
    api.get(`/api/gmail-recruiters?email=${encodeURIComponent(email)}`)
      .then((result) => { if (active && activeEmailRef.current === email) setRecruiters(result); })
      .catch((requestError) => { if (active && activeEmailRef.current === email) setRecruiterError(requestError.message); });
    return () => { active = false; };
  }, [email]);

  useEffect(() => {
    if (!gmailProfile?.authorization_in_progress) return undefined;
    const timer = window.setInterval(() => {
      loadProfile().catch(() => {});
    }, 2000);
    return () => window.clearInterval(timer);
  }, [gmailProfile?.authorization_in_progress, loadProfile]);

  async function action(name, label) {
    const requestedEmail = email;
    setBusy(name);
    setError('');
    setNotice('');
    if (name === 'authorize') setLinkClicked(false);
    try {
      const next = await api.post(`/api/gmail-profiles/${name}`, { email: requestedEmail });
      if (activeEmailRef.current !== requestedEmail) return;
      setGmailProfile(next);
      if (next.state !== 'authorized' || name !== 'authorize') setNotice(label);
    } catch (requestError) {
      if (activeEmailRef.current !== requestedEmail) return;
      setError(requestError.message);
      await loadProfile().catch(() => {});
    } finally {
      if (activeEmailRef.current === requestedEmail) setBusy('');
    }
  }

  async function syncInbox() {
    const requestedEmail = email;
    setSyncingInbox(true);
    setInboxError('');
    try {
      const result = await api.post('/api/gmail-inbox/sync', { email: requestedEmail });
      if (activeEmailRef.current === requestedEmail) {
        setInbox(result);
        await extractRecruiters(requestedEmail);
      }
    } catch (requestError) {
      if (activeEmailRef.current === requestedEmail) setInboxError(requestError.message);
    } finally {
      if (activeEmailRef.current === requestedEmail) setSyncingInbox(false);
    }
  }

  async function extractRecruiters(requestedEmail = email) {
    setExtractingRecruiters(true);
    setRecruiterError('');
    try {
      const result = await api.post('/api/gmail-recruiters/extract', { email: requestedEmail });
      if (activeEmailRef.current === requestedEmail) setRecruiters(result);
    } catch (requestError) {
      if (activeEmailRef.current === requestedEmail) setRecruiterError(requestError.message);
    } finally {
      if (activeEmailRef.current === requestedEmail) setExtractingRecruiters(false);
    }
  }

  const conversationTab = (conversation) => {
    const latestCategory = conversation.messages.at(-1)?.category;
    if (['recruiter', 'interview', 'rtr'].includes(latestCategory)) return 'direct';
    if (latestCategory === 'automated') return 'automated';
    return 'promotions';
  };
  const conversations = inbox?.conversations || [];
  const tabConversations = {
    direct: conversations.filter((conversation) => conversationTab(conversation) === 'direct'),
    promotions: conversations.filter((conversation) => conversationTab(conversation) === 'promotions'),
    automated: conversations.filter((conversation) => conversationTab(conversation) === 'automated'),
  };

  return (
    <>
      <PageHeader title="Customer Gmail" />
      <div className="gmail-tab-strip" aria-label="Open customer Gmail profiles">
        <div className="gmail-tab-scroll" role="tablist" aria-label="Customers">
          {visibleTabs.map((address) => {
            const person = customers.find((row) => row.email === address);
            return (
              <div className={`gmail-tab ${address === email ? 'is-active' : ''}`} key={address}>
                <button type="button" role="tab" aria-selected={address === email} className="gmail-tab-select" onClick={() => openCustomer(address)} title={address}>
                  <span className="gmail-tab-icon" aria-hidden="true">✉</span>
                  <span className="gmail-tab-name">{person?.name || address}</span>
                </button>
                {visibleTabs.length > 1 ? <button type="button" className="gmail-tab-close" aria-label={`Close ${person?.name || address} tab`} onClick={() => closeCustomer(address)}>×</button> : null}
              </div>
            );
          })}
        </div>
        {isAdmin ? (
          <div className="gmail-tab-add" ref={menuRef}>
            <button type="button" className="gmail-tab-plus" aria-label="Open or add a customer Gmail profile" aria-expanded={menuOpen} onClick={() => setMenuOpen((previous) => !previous)} title="Open or add a customer">+</button>
            {menuOpen ? (
              <div className="gmail-tab-menu">
                <strong>Open a customer</strong>
                <div className="gmail-tab-options">
                  {customers.filter((person) => !visibleTabs.includes(person.email)).length ? customers.filter((person) => !visibleTabs.includes(person.email)).map((person) => (
                    <button type="button" key={person.email} onClick={() => openCustomer(person.email)}>
                      <span>{person.name || person.email}</span><small>{person.email}</small>
                    </button>
                  )) : <p className="muted">All customers are already open.</p>}
                </div>
                <form className="gmail-tab-new" onSubmit={addCustomer}>
                  <strong>Add a new customer</strong>
                  <label>Name<input value={newName} onChange={(event) => setNewName(event.target.value)} required placeholder="Customer name" /></label>
                  <label>Gmail address<input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} required placeholder="name@gmail.com" /></label>
                  <Button type="submit" disabled={adding}>{adding ? 'Adding…' : 'Add and open'}</Button>
                </form>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {email ? <p className="gmail-active-label">Viewing <strong>{activeCustomer?.name || email}</strong> · {email}</p> : null}
      {error ? <p className="error-banner">{error}</p> : null}
      {notice ? <p className="success-banner">{notice}</p> : null}

      {isAdmin && email && state !== 'authorized' ? (
        <Card title="Step 1 · Allow this account to test the app">
          <p>In the Google Cloud project that owns this app’s Gmail credentials, add <strong>{email}</strong> as a test user.</p>
          <ol className="gmail-setup-steps">
            <li>Open Google Auth Platform → Audience in the project that created the Gmail OAuth credentials.</li>
            <li>Under Test users, choose Add users, enter <strong>{email}</strong>, and save.</li>
            <li>Return here and confirm the account was added.</li>
          </ol>
          <a className="btn btn-ghost" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noopener noreferrer">Open Google Cloud Audience ↗</a>
          <label className="gmail-test-confirm">
            <input type="checkbox" checked={testUserAdded === email} onChange={(event) => setTestUserAdded(event.target.checked ? email : '')} />
            I added {email} as a test user
          </label>
          <p className="muted">Google manages this list. This confirmation does not add the account automatically. Test users may still see Google’s testing warning.</p>
        </Card>
      ) : null}

      <Card title={state === 'authorized' ? 'Customer Gmail account' : 'Step 2 · Connect customer Gmail'}>
        {email ? (
          <>
            <div className="feature-row"><span>Customer</span><strong>{gmailProfile?.display_name || activeCustomer?.name || email}</strong></div>
            <div className="feature-row"><span>Gmail address</span><span>{email}</span></div>
            <div className="feature-row"><span>Status</span><Badge tone={badgeTone[state] || 'stopped'}>{state === 'authorized' ? 'Connected' : state === 'pending' ? 'Not connected yet' : state}</Badge></div>
            {gmailProfile?.problem_summary ? <p className="muted">{gmailProfile.problem_summary}</p> : null}
            {gmailProfile?.last_successful_check ? <p className="muted">Last health check: {new Date(gmailProfile.last_successful_check).toLocaleString()}</p> : null}
            {gmailProfile?.authorization_in_progress ? (
              <div className="gmail-connect-step" role="status">
                <strong>Finish connecting this Gmail account</strong>
                {authorizationUrl ? (
                  <>
                    <p>Step 1: Open Google sign in for {email}.</p>
                    <a className="btn gmail-open-link" href={authorizationUrl} target="_blank" rel="noopener noreferrer" onClick={() => setLinkClicked(true)}>Open Google sign in ↗</a>
                    <p>{linkClicked ? 'Google sign in was opened. Complete the steps in that tab; this page will update when done.' : 'This link opens Google in a new tab. Click it to continue.'}</p>
                    <p className="muted">If Google says the app is unverified or in testing, continue only if this is your own trusted app. The Google Cloud app owner must add your account as a test user or complete verification for wider use.</p>
                  </>
                ) : <p>Preparing your Google sign in link. This can take a few seconds.</p>}
              </div>
            ) : null}
            <div className="row gmail-actions">
              {!gmailProfile?.authorization_in_progress && state !== 'authorized' && state !== 'disabled' && state !== 'paused' ? (
                <Button disabled={Boolean(busy) || (isAdmin && testUserAdded !== email)} onClick={() => action('authorize', 'Preparing your Google sign in link below.')}>{busy === 'authorize' ? 'Preparing…' : 'Connect Gmail'}</Button>
              ) : null}
            </div>
            <details className="gmail-account-controls">
              <summary>Account controls</summary>
              <p className="muted">These controls change access for this customer. They do not open Gmail.</p>
              <div className="row">
              {state === 'authorized' ? (
                <>
                  <Button variant="ghost" disabled={Boolean(busy)} onClick={() => action('refresh', 'Health checked.')}>{busy === 'refresh' ? 'Checking…' : 'Check health'}</Button>
                  <Button variant="ghost" disabled={Boolean(busy)} onClick={() => action('pause', 'Gmail access paused.')}>Pause access</Button>
                  <Button variant="danger" disabled={Boolean(busy)} onClick={() => action('revoke', 'Gmail authorization revoked.')}>Revoke authorization</Button>
                </>
              ) : null}
              {state === 'paused' ? <Button disabled={Boolean(busy)} onClick={() => action('resume', 'Gmail access resumed.')}>Resume access</Button> : null}
              {state === 'disabled' ? <Button disabled={Boolean(busy)} onClick={() => action('enable', 'Gmail profile enabled.')}>Enable profile</Button> : null}
              {state !== 'disabled' ? <Button variant="ghost" disabled={Boolean(busy)} onClick={() => action('disable', 'Gmail profile disabled.')}>Disable profile</Button> : null}
              </div>
            </details>
          </>
        ) : <p className="muted">Use + above to add a customer and manage their Gmail access.</p>}
      </Card>

      {email ? (
        <details className="card gmail-collapsible">
          <summary className="card-title">Inbox and conversations <span className="gmail-collapsible-hint">Click to open</span></summary>
          <div className="gmail-inbox-heading">
            <div>
              <p>Review messages for <strong>{activeCustomer?.name || email}</strong>. The first update checks up to 100 recent messages; later updates pick up changes automatically.</p>
              <p className="muted">All connected customer accounts are refreshed in the background. Use Sync inbox for an immediate update.</p>
              {inbox?.sync?.last_success_at ? <p className="muted">Last updated: {new Date(inbox.sync.last_success_at).toLocaleString()}</p> : <p className="muted">This inbox has not been updated yet.</p>}
            </div>
            <Button disabled={state !== 'authorized' || syncingInbox} onClick={syncInbox}>{syncingInbox ? 'Syncing inbox…' : 'Sync inbox'}</Button>
          </div>
          {state !== 'authorized' ? <p className="muted">Connect this customer's Gmail account above to update their inbox.</p> : null}
          {inboxError ? <p className="error-banner" role="alert">{inboxError}</p> : null}
          {inbox?.sync?.history_gap ? <p className="gmail-inbox-warning">Google's older change history expired. Recent mail was checked again; some older changes may need manual review.</p> : null}
          {inbox?.sync?.status === 'error' ? <p className="gmail-inbox-warning">The last update stopped safely. Try Sync inbox again.</p> : null}
          {inbox?.conversations?.length ? (
            <>
              <div className="gmail-mail-tabs" role="tablist" aria-label="Inbox categories">
                {[
                  ['direct', 'Direct reachout'],
                  ['promotions', 'Promotions'],
                  ['automated', 'Automated mail'],
                ].map(([key, label]) => (
                  <button type="button" role="tab" aria-selected={mailTab === key} className={"gmail-mail-tab " + (mailTab === key ? 'is-active' : '')} onClick={() => setMailTab(key)} key={key}>
                    <span>{label}</span><strong>{tabConversations[key].length}</strong>
                  </button>
                ))}
              </div>
              <p className="muted gmail-mail-tab-description">
                {mailTab === 'direct' ? 'Messages from identifiable human recruiters and recruiter follow-ups.' : mailTab === 'promotions' ? 'Job opportunities, job alerts, offers, newsletters, social updates, and other promotional messages.' : 'System-generated messages such as application confirmations and no-reply updates.'}
              </p>
              <div className="gmail-conversation-list">
              {tabConversations[mailTab].map((conversation) => (
                <details className="gmail-conversation" key={conversation.thread_id}>
                  <summary>
                    <span className="gmail-conversation-title">{conversation.messages.at(-1)?.subject || 'No subject'}</span>
                    <span className="muted">{conversation.messages.length} message{conversation.messages.length === 1 ? '' : 's'} · {new Date(conversation.messages.at(-1)?.received_at).toLocaleString()}</span>
                  </summary>
                  <div className="gmail-message-list">
                    {conversation.messages.map((message) => (
                      <article className="gmail-message" key={message.message_id}>
                        <div className="gmail-message-head">
                          <strong>{message.direction === 'outgoing' ? 'Sent' : 'Received'} · {message.sender}</strong>
                          <span className="muted">{new Date(message.received_at).toLocaleString()}</span>
                        </div>
                        <p className="gmail-message-subject">{message.subject || 'No subject'}</p>
                        <p><span className="gmail-message-category">{message.category === 'rtr' ? 'Right to represent' : message.category}</span> {message.reason}</p>
                        {message.excerpt ? <p className="gmail-message-excerpt">{message.excerpt}</p> : null}
                      </article>
                    ))}
                  </div>
                </details>
              ))}
              </div>
              {!tabConversations[mailTab].length ? <p className="muted">No messages in this tab yet.</p> : null}
            </>
          ) : inbox && !inboxError ? <p className="muted">No conversations saved for this customer yet.</p> : null}
        </details>
      ) : null}

      {email ? (
        <details className="card gmail-collapsible">
          <summary className="card-title">Recruiter information <span className="gmail-collapsible-hint">Click to open</span></summary>
          <div className="gmail-inbox-heading">
            <div>
              <p>Review recruiter details found in this customer's conversations. Every detail keeps its source message.</p>
              <p className="muted">{recruiters?.messages_scanned ? `${recruiters.messages_scanned} relevant message${recruiters.messages_scanned === 1 ? '' : 's'} reviewed.` : 'Sync the inbox first, then extract recruiter details.'}</p>
            </div>
            <Button disabled={!inbox?.conversations?.length || extractingRecruiters} onClick={() => extractRecruiters()}>{extractingRecruiters ? 'Extracting…' : 'Extract recruiter details'}</Button>
          </div>
          {recruiterError ? <p className="error-banner" role="alert">{recruiterError}</p> : null}
          {recruiters?.records?.length ? (
            <div className="gmail-recruiter-list">
              {recruiters.records.map((record) => {
                const fields = record.fields || {};
                const display = (name) => fields[name]?.value || 'Not found';
                const fieldDetail = (name) => {
                  const field = fields[name];
                  if (!field) return null;
                  const source = field.evidence?.[0]?.message_id;
                  return `${Math.round(Number(field.confidence || 0) * 100)}% confidence${source ? ` · source ${source}` : ''}`;
                };
                const linkValues = Array.isArray(fields.links)
                  ? fields.links.map((item) => item?.value || item).filter(Boolean)
                  : fields.links?.value
                    ? [fields.links.value]
                    : fields.links
                      ? [fields.links]
                      : [];
                const links = linkValues.join(', ');
                return (
                  <details className="gmail-recruiter" key={record.recruiter_id}>
                    <summary><strong>{display('name') !== 'Not found' ? display('name') : display('email')}</strong><span className="muted">{display('company')}</span></summary>
                    <div className="gmail-recruiter-fields">
                      {['email', 'phone', 'company', 'role'].map((name) => (
                        <div className="feature-row" key={name}><span>{name}</span><span className="gmail-recruiter-value"><strong>{display(name)}</strong>{fieldDetail(name) ? <small>{fieldDetail(name)}</small> : null}</span></div>
                      ))}
                      {links ? <div className="feature-row"><span>Links</span><span>{links}</span></div> : null}
                      <p className="muted">Evidence is retained per field and tied to the source Gmail message.</p>
                      {Object.entries(record.conflicts || {}).length ? <p className="gmail-inbox-warning">Some details conflict across messages and need review.</p> : null}
                    </div>
                  </details>
                );
              })}
            </div>
          ) : recruiters && !recruiterError ? <p className="muted">No recruiter records have been extracted yet.</p> : null}
        </details>
      ) : null}

      <Card title="What happens next">
        <p>Inbox review and recruiter information are available above. Reply controls will arrive in a later phase.</p>
      </Card>
    </>
  );
}
