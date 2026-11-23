import { useMemo } from 'react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { FLOW_NODES } from './ApplyFlowGraph';

const STATUS_TONE = {
  paused: 'paused',
  running: 'running',
  recording: 'running',
  recorded: 'paused',
  applied: 'connected',
  failed: 'disconnected',
  skipped: 'paused',
  waiting: 'paused',
};

const STATUS_LABEL = {
  paused: 'Waiting for you',
  running: 'Applying now',
  recording: 'Recording you',
  recorded: 'Playbook ready',
  applied: 'Submitted',
  failed: 'Blocked',
  skipped: 'Skipped',
  waiting: 'Waiting',
};

export function ApplyFlowInspector({
  nodeId,
  snapshot,
  selectedJobId,
  jobUrl,
  jobTitle,
  teacherProfileId,
  replayProfileIds,
  playbook,
  saving,
  error,
  onJobId,
  onJobUrl,
  onJobTitle,
  onTeacherProfile,
  onToggleReplay,
  onStart,
  onStopRecording,
  onReplay,
  onOpenHeaded,
  onPickResume,
  pickedResume,
  hitlAnswers,
  onHitlAnswer,
  onResumeHitl,
  onContinueResume,
}) {
  const meta = FLOW_NODES.find((node) => node.id === nodeId);
  const latest = snapshot?.latest;
  const jobs = snapshot?.jobs || [];
  const profiles = snapshot?.profiles || [];
  const admin = Boolean(snapshot?.can_select_profiles);
  const results = snapshot?.replay_results || [];
  const hitl = snapshot?.hitl || (latest?.current_step === 'hitl' ? { questions: latest.questions || [], profile_id: latest.profile_id } : null);

  const filteredJobs = useMemo(() => {
    const query = jobUrl.trim().toLowerCase();
    if (!query || selectedJobId) return jobs.slice(0, 40);
    return jobs.filter((job) => (
      `${job.job_title} ${job.company} ${job.job_url}`.toLowerCase().includes(query)
    )).slice(0, 40);
  }, [jobs, jobUrl, selectedJobId]);

  return (
    <aside className="flow-inspector">
      <p className="flow-inspector-kicker">{meta ? `Step ${meta.step}` : 'Step'}</p>
      <h2>{meta?.label || 'Details'}</h2>
      <p className="muted">{meta?.hint}</p>

      {latest ? (
        <div className="flow-inspector-status">
          <Badge tone={STATUS_TONE[latest.status] || 'stopped'}>
            {STATUS_LABEL[latest.status] || latest.status}
          </Badge>
          <span>{latest.company_name}</span>
        </div>
      ) : null}

      {['record', 'resume', 'replay', 'hitl'].includes(nodeId) ? (
        <FillStatusBar progress={snapshot?.fill_progress} />
      ) : null}

      {error ? <p className="error-banner">{error}</p> : null}

      {nodeId === 'job' ? (
        <JobFields
          jobs={filteredJobs}
          selectedJobId={selectedJobId}
          jobUrl={jobUrl}
          jobTitle={jobTitle}
          profiles={profiles}
          teacherProfileId={teacherProfileId}
          admin={admin}
          onJobId={onJobId}
          onJobUrl={onJobUrl}
          onJobTitle={onJobTitle}
          onTeacherProfile={onTeacherProfile}
          onStart={onStart}
          onOpenHeaded={onOpenHeaded}
          saving={saving}
        />
      ) : null}

      {nodeId === 'record' ? (
        <RecordFields
          latest={latest}
          onStopRecording={onStopRecording}
          onOpenHeaded={onOpenHeaded}
          onPickResume={onPickResume}
          saving={saving}
          pickedResume={pickedResume}
        />
      ) : null}

      {nodeId === 'playbook' ? (
        <PlaybookFields playbook={playbook} latest={latest} />
      ) : null}

      {nodeId === 'resume' ? (
        <ResumeFields
          resume={snapshot?.resume}
          latest={latest}
          pickedResume={pickedResume}
          onPickResume={onPickResume}
          onContinueResume={onContinueResume}
          saving={saving}
        />
      ) : null}

      {nodeId === 'hitl' ? (
        <HitlFields
          hitl={hitl}
          answers={hitlAnswers}
          onAnswer={onHitlAnswer}
          onResumeHitl={onResumeHitl}
          onOpenHeaded={onOpenHeaded}
          onPickResume={onPickResume}
          saving={saving}
        />
      ) : null}

      {nodeId === 'replay' || nodeId === 'done' ? (
        <ReplayFields
          results={results}
          latest={latest}
          profiles={profiles}
          teacherProfileId={teacherProfileId}
          replayProfileIds={replayProfileIds}
          admin={admin}
          onToggleReplay={onToggleReplay}
          onReplay={onReplay}
          saving={saving}
        />
      ) : null}
    </aside>
  );
}

function JobFields({
  jobs, selectedJobId, jobUrl, jobTitle, profiles, teacherProfileId, admin,
  onJobId, onJobUrl, onJobTitle, onTeacherProfile, onStart, onOpenHeaded, saving,
}) {
  const teacher = profiles.find((profile) => profile.id === teacherProfileId);
  const passport = teacher?.passport;
  return (
    <>
      <p className="muted">
        {admin
          ? 'Select the profile that will fill this job by hand. Other profiles are chosen later, at Replay others.'
          : 'This login records with its own profile.'}
      </p>
      {passport && !passport.ready ? (
        <p className="error-banner">{passport.label} — finish Profile.</p>
      ) : null}
      <div className="flow-profile-list">
        {profiles.map((profile) => (
          <ProfileChoice
            key={profile.id}
            profile={profile}
            type={admin ? 'radio' : 'checkbox'}
            name="teacher-profile"
            checked={teacherProfileId === profile.id}
            disabled={!admin}
            onChange={() => onTeacherProfile(profile.id)}
          />
        ))}
      </div>
      <Field label="Jobs already in the database">
        <select
          value={selectedJobId}
          onChange={(event) => onJobId(event.target.value)}
        >
          <option value="">Pick a saved job…</option>
          {jobs.map((job) => (
            <option key={`${job.source}-${job.id}`} value={String(job.id)}>
              {job.company} — {job.job_title || job.job_url}
              {admin && job.profile_email ? ` · ${job.profile_email}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Or paste a job link">
        <input
          value={jobUrl}
          onChange={(event) => onJobUrl(event.target.value)}
          placeholder="https://job-boards.greenhouse.io/..."
        />
      </Field>
      <Field label="Job title">
        <input
          value={jobTitle}
          onChange={(event) => onJobTitle(event.target.value)}
          placeholder="Software Engineer, Infrastructure"
        />
      </Field>
      <div className="flow-actions">
        <Button onClick={onStart} disabled={saving || !jobUrl.trim() || !teacherProfileId}>
          {saving ? 'Opening…' : 'Open job and record'}
        </Button>
        <Button variant="ghost" onClick={onOpenHeaded} disabled={saving || !jobUrl.trim()}>
          Open headed
        </Button>
      </div>
    </>
  );
}

function FillStatusBar({ progress }) {
  const stages = progress?.stages || [];
  const current = stages.find((row) => row.state === 'current');
  if (!current) return null;
  const ageSec = Math.max(0, Math.round((Number(progress.age_ms) || 0) / 1000));
  const filling = ['open', 'playbook', 'profile', 'llm', 'live'].includes(progress?.stage);
  const stillWorking = filling && Number(progress.age_ms) > 3000;
  const detail = String(progress?.detail || '').trim() || current.label;
  return (
    <div className="fill-status" aria-label="Fill progress">
      <ol className="fill-status-bar">
        {stages.map((row) => (
          <li key={row.id} className={`fill-status-step is-${row.state}`}>
            <span className="fill-status-index">{row.state === 'done' ? '✓' : row.step}</span>
            <span className="fill-status-label">{row.label}</span>
          </li>
        ))}
      </ol>
      <p className="fill-status-now">
        {`Now: ${detail} · updated ${ageSec}s ago`}
        {stillWorking ? ' · still working…' : ''}
      </p>
    </div>
  );
}

function RecordFields({ latest, onStopRecording, onOpenHeaded, onPickResume, saving, pickedResume }) {
  if (!latest) {
    return <p className="muted">Submit a job link first. A headed browser will open for you to fill.</p>;
  }
  return (
    <>
      <p className="muted">
        We prepare the playbook, fill the page from resume, profile, and saved answers, then leave
        leftover required fields for DeepSeek. Review the headed form and click Submit yourself.
      </p>
      <p className="muted">
        Playwright Chrome cannot open Finder from Attach. Use Choose resume in Finder to pick the file yourself.
      </p>
      {pickedResume ? <p className="muted">Attached {pickedResume}</p> : null}
      {latest.job_url ? <p className="muted">{latest.job_url}</p> : null}
      <div className="flow-actions">
        <Button onClick={onPickResume} disabled={saving || latest.status !== 'recording'}>
          {saving ? 'Waiting for Finder…' : 'Choose resume in Finder'}
        </Button>
        <Button onClick={onStopRecording} disabled={saving || latest.status !== 'recording'}>
          {saving ? 'Saving…' : 'Stop recording'}
        </Button>
        <Button variant="ghost" onClick={onOpenHeaded} disabled={saving || !latest.job_url}>
          Open headed
        </Button>
      </div>
    </>
  );
}

function PlaybookFields({ playbook, latest }) {
  if (!latest?.playbook_text && !playbook) {
    return <p className="muted">The templated playbook appears here after you finish the first apply.</p>;
  }
  return (
    <Field label="Playbook (.md) — profile values stay dynamic">
      <textarea
        className="workflow-playbook"
        rows="16"
        value={playbook}
        readOnly
      />
    </Field>
  );
}

function ResumeFields({ resume, latest, pickedResume, onPickResume, onContinueResume, saving }) {
  const file = resume?.resume || '';
  const name = resume?.filename || pickedResume || (file ? file.split(/[\\/]/).pop() : '');
  return (
    <>
      <p className="muted">
        {resume?.email ? `${resume.email}: ` : ''}
        Choose the resume from your desktop. We parse it, fill the form, click submit to see remaining required questions, propose answers from the profile, resume, and DeepSeek, then wait for you to review them.
      </p>
      <Field label="Resume path">
        <input readOnly value={file || name || ''} placeholder="No resume linked yet" />
      </Field>
      {name ? <p className="muted">Linked {name}</p> : null}
      <div className="flow-actions">
        <Button variant="ghost" onClick={onPickResume} disabled={saving}>
          {saving ? 'Waiting for Finder…' : 'Choose resume on Desktop'}
        </Button>
        <Button onClick={onContinueResume} disabled={saving || !(file || name)}>
          {saving ? 'Parsing…' : 'Parse resume and continue'}
        </Button>
      </div>
    </>
  );
}

function displayHitlValue(value) {
  if (value && typeof value === 'object') return '';
  const text = String(value || '').trim();
  if (!text || /\{\{(?:profile\.[a-z0-9_]+|hitl)\}\}/i.test(text)) return '';
  if (/\[object Object\]/i.test(text)) return '';
  if (/^(profile\.)?(open_to_relocation|current_title|current_company|default_resume)$/i.test(text)) return '';
  return text;
}

function HitlFields({ hitl, answers, onAnswer, onResumeHitl, onOpenHeaded, onPickResume, saving }) {
  const questions = hitl?.questions || [];
  const missing = questions.filter((row) => (
    !displayHitlValue(answers?.[row.key || row.label] ?? row.value)
  ));
  const needsResume = questions.some((row) => row.attach || /resume|cv/i.test(row.label || ''));
  const reviewed = questions.some((row) => displayHitlValue(answers?.[row.key || row.label] ?? row.value));
  const formUrl = hitl?.form_url || '';
  if (!questions.length) {
    return <p className="muted">No missing job questions right now. Replay will pause here if a profile cannot fill a field.</p>;
  }
  return (
    <>
      <p className="muted">
        {hitl.email ? `${hitl.email}: ` : ''}
        {reviewed
          ? 'Answers were filled from the resume, profile, and DeepSeek. Review them, change any that are wrong, then continue.'
          : 'Fill the missing fields here or in the headed form. Replay saves the answers to the profile.'}
      </p>
      {formUrl ? (
        <Field label="Headed form">
          <input readOnly value={formUrl} />
        </Field>
      ) : null}
      <ul className="hitl-watch-list">
        {questions.map((question) => {
          const key = question.key || question.label;
          const value = (answers?.[key] ?? displayHitlValue(question.value)) || '';
          const options = question.options || [];
          const filled = Boolean(displayHitlValue(value));
          return (
            <li key={key} className={filled ? 'is-captured' : 'is-needed'}>
              <label>
                <strong>{question.label.replace(/\*+$/, '')}</strong>
                {question.attach ? (
                  <span>{displayHitlValue(value) || 'Choose a resume'}</span>
                ) : options.length ? (
                  <select
                    value={value}
                    className={filled ? '' : 'is-needed'}
                    onChange={(event) => onAnswer(key, event.target.value)}
                  >
                    <option value="">Select…</option>
                    {options.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                    {filled && !options.includes(value) ? <option value={value}>{value}</option> : null}
                  </select>
                ) : (
                  <input
                    value={value}
                    className={filled ? '' : 'is-needed'}
                    onChange={(event) => onAnswer(key, event.target.value)}
                  />
                )}
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flow-actions">
        {needsResume ? (
          <Button variant="ghost" onClick={onPickResume} disabled={saving}>
            {saving ? 'Waiting for Finder…' : 'Choose resume in Finder'}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onOpenHeaded} disabled={saving || !hitl}>
          Open headed form
        </Button>
        <Button onClick={onResumeHitl} disabled={saving || missing.length}>
          {saving ? 'Continuing…' : missing.length ? `Waiting on ${missing.length} field${missing.length === 1 ? '' : 's'}` : 'Save and continue'}
        </Button>
      </div>
    </>
  );
}

function ReplayFields({
  results, latest, profiles, teacherProfileId, replayProfileIds, admin, onToggleReplay, onReplay, saving,
}) {
  const others = profiles.filter((profile) => profile.id !== teacherProfileId);
  return (
    <>
      <p className="muted">
        {admin
          ? 'Check every other profile that should submit this same job. Each checked profile_id is applied from the playbook.'
          : 'The local LLM gets this playbook plus Playwright CLI skills and applies as each other profile.'}
      </p>
      {admin ? (
        <div className="flow-profile-list">
          {others.map((profile) => (
            <ProfileChoice
              key={profile.id}
              profile={profile}
              type="checkbox"
              checked={replayProfileIds.includes(profile.id)}
              onChange={() => onToggleReplay(profile.id)}
            />
          ))}
          {!others.length ? <p className="muted">No other profiles are in the database yet.</p> : null}
        </div>
      ) : null}
      {results.length ? (
        <ul className="flow-replay-list">
          {results.map((row) => (
            <li key={row.email}>
              <Badge tone={STATUS_TONE[row.status] || 'stopped'}>
                {STATUS_LABEL[row.status] || row.status}
              </Badge>
              <span>{row.email}</span>
              {row.progress?.last_command ? (
                <em>{row.progress.last_command}</em>
              ) : row.error ? <em>{row.error}</em> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No other profiles have been replayed yet.</p>
      )}
      <div className="flow-actions">
        <Button
          onClick={onReplay}
          disabled={saving || latest?.status === 'running' || !latest?.playbook_text || (admin && !replayProfileIds.length)}
        >
          {saving ? 'Replaying…' : 'Replay other profiles'}
        </Button>
      </div>
    </>
  );
}

function ProfileChoice({ profile, type, name, checked, disabled, onChange }) {
  return (
    <label className={`flow-profile-card ${checked ? 'is-selected' : ''}`}>
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span className="flow-profile-meta">
        <strong>{profile.name || profile.email}</strong>
        <span>{profileDetails(profile)}</span>
      </span>
    </label>
  );
}

function profileDetails(profile) {
  return [
    profile.passport?.label,
    profile.email,
    profile.phone,
    profile.location,
    profile.current_title,
    profile.linkedin_url,
  ].filter(Boolean).join(' · ');
}
