import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import {
  ApplyFlowGraph,
  focusCopy,
  statesFromVisible,
  targetFromNodes,
  walkPath,
} from '../components/features/ApplyFlowGraph';
import { ApplyFlowInspector } from '../components/features/ApplyFlowInspector';
import { useProfile } from '../context/ProfileContext';

const STEP_MS = 320;
const FILLING_STAGES = ['open', 'playbook', 'profile', 'llm', 'live'];

function flowPollMs(snapshot) {
  const stage = snapshot?.fill_progress?.stage;
  if (FILLING_STAGES.includes(stage)) return 1000;
  if (stage === 'finish') return 2000;
  return 4000;
}

export function FlowPage() {
  const { user, profile } = useProfile();
  const [snapshot, setSnapshot] = useState(null);
  const [selected, setSelected] = useState('job');
  const [selectedJobId, setSelectedJobId] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [teacherProfileId, setTeacherProfileId] = useState(null);
  const [replayProfileIds, setReplayProfileIds] = useState([]);
  const [playbook, setPlaybook] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [follow, setFollow] = useState(true);
  const [walkKey, setWalkKey] = useState('');
  const [hitlAnswers, setHitlAnswers] = useState({});
  const [pickedResume, setPickedResume] = useState('');
  const hitlAnswersRef = useRef({});
  const hitlKeyRef = useRef('');
  const displayNodes = useFlowWalk(snapshot, walkKey, follow, setSelected);
  hitlAnswersRef.current = hitlAnswers;

  function load() {
    const params = new URLSearchParams();
    if (snapshot?.company) params.set('company', snapshot.company);
    if (teacherProfileId) params.set('profile_id', String(teacherProfileId));
    const query = params.toString() ? `?${params.toString()}` : '';
    return api.get(`/api/flow${query}`)
      .then((data) => {
        setSnapshot(data);
        if (data.latest?.playbook_text != null) setPlaybook(data.latest.playbook_text);
        const nextHitl = data.hitl?.questions?.length ? data.hitl : null;
        const nextKey = nextHitl
          ? `${nextHitl.email || ''}:${nextHitl.profile_id || ''}:${nextHitl.questions.map((row) => row.key || row.label).join('|')}`
          : '';
        if (nextKey !== hitlKeyRef.current) {
          hitlKeyRef.current = nextKey;
          setHitlAnswers(Object.fromEntries((nextHitl?.questions || []).map((row) => [
            row.key || row.label,
            displayHitlValue(row.value),
          ])));
        } else if (nextHitl && !Object.keys(hitlAnswersRef.current).length) {
          setHitlAnswers(Object.fromEntries(nextHitl.questions.map((row) => [
            row.key || row.label,
            displayHitlValue(row.value),
          ])));
        }
        if (data.latest?.profile_id) {
          setTeacherProfileId((current) => current ?? data.latest.profile_id);
        } else if (teacherProfileId == null && data.profiles?.length) {
          const preferred = data.can_select_profiles
            ? data.profiles.find((row) => row.email !== user?.email) || data.profiles[0]
            : data.profiles.find((row) => row.email === user?.email) || data.profiles[0];
          if (preferred) setTeacherProfileId(preferred.id);
        }
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, flowPollMs(snapshot));
    return () => clearInterval(timer);
  }, [user?.email, snapshot?.company, teacherProfileId, snapshot?.fill_progress?.stage]);

  function pickJob(jobId) {
    setSelectedJobId(jobId);
    const job = (snapshot?.jobs || []).find((row) => String(row.id) === String(jobId));
    if (!job) return;
    setJobUrl(job.job_url || '');
    setJobTitle(job.job_title || '');
  }

  function pickTeacher(id) {
    if (!snapshot?.can_select_profiles) return;
    setTeacherProfileId(id);
    setReplayProfileIds((current) => current.filter((item) => item !== id));
  }

  function toggleReplay(id) {
    if (!snapshot?.can_select_profiles || id === teacherProfileId) return;
    setReplayProfileIds((current) => (
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    ));
  }

  async function start() {
    setSaving(true);
    setError('');
    try {
      const started = await api.post('/api/flow/start', {
        job_id: selectedJobId ? Number(selectedJobId) : undefined,
        job_url: jobUrl,
        job_title: jobTitle,
        teacher_profile_id: teacherProfileId,
        replay_profile_ids: [],
      });
      setSnapshot((current) => ({
        ...(current || {}),
        ...started,
        company: started.company,
        latest: started.latest,
      }));
      setPlaybook(started.latest?.playbook_text || '');
      setFollow(true);
      setWalkKey(`${started.latest?.thread_id || Date.now()}:start`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function pickResume() {
    const latest = snapshot?.latest;
    if (!latest?.thread_id) return;
    const hitl = snapshot?.hitl;
    const resumeKey = (hitl?.questions || []).find((row) => row.attach || /resume|cv/i.test(row.label || ''))?.key
      || (latest.current_step === 'hitl' ? 'profile.default_resume' : '');
    setSaving(true);
    setError('');
    try {
      const picked = await api.post('/api/flow/pick-resume', {
        thread_id: latest.thread_id,
        profile_id: hitl?.profile_id || snapshot?.resume?.profile_id || latest.profile_id,
        attach: latest.current_step === 'hitl' || latest.current_step === 'resume' ? false : undefined,
      });
      setPickedResume(picked.filename || picked.resume || '');
      if (picked.resume_step || picked.latest) {
        setSnapshot((current) => ({
          ...(current || {}),
          latest: picked.latest || current?.latest,
          resume: picked.resume_step || current?.resume,
        }));
      }
      if (resumeKey && picked.resume) {
        setHitlAnswers((current) => ({ ...current, [resumeKey]: picked.resume }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openHeaded() {
    const latest = snapshot?.latest;
    const url = latest?.job_url || jobUrl;
    if (!url) return;
    setSaving(true);
    setError('');
    try {
      const opened = await api.post('/api/flow/open', {
        thread_id: latest?.thread_id,
        job_url: url,
      });
      if (opened?.headed?.restored || opened?.headed?.existing || opened?.headed?.submitted) {
        setError(opened.headed.message || '');
        if (opened.latest || opened.hitl || opened.headed?.submitted) {
          setSnapshot((current) => ({
            ...(current || {}),
            ...opened,
            latest: opened.latest || current?.latest,
            hitl: 'hitl' in opened ? opened.hitl : current?.hitl,
            replay_results: opened.results || opened.replay_results || current?.replay_results,
            nodes: opened.nodes || current?.nodes,
          }));
        }
        if (opened.latest?.status === 'applied' || opened.headed?.submitted) {
          hitlKeyRef.current = '';
          setHitlAnswers({});
          setFollow(true);
          setWalkKey(`${opened.latest?.thread_id || latest?.thread_id}:done`);
        }
      } else if (opened?.headed?.message) {
        setError(opened.headed.message);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function stopRecording() {
    const latest = snapshot?.latest;
    if (!latest?.thread_id) return;
    setSaving(true);
    setError('');
    try {
      const stopped = await api.post('/api/flow/stop', { thread_id: latest.thread_id });
      setSnapshot((current) => ({
        ...(current || {}),
        ...stopped,
        latest: stopped.latest,
      }));
      setPlaybook(stopped.latest?.playbook_text || stopped.playbook || '');
      setFollow(true);
      setWalkKey(`${stopped.latest?.thread_id || latest.thread_id}:${stopped.latest?.current_step === 'hitl' ? 'hitl' : 'playbook'}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function resumeHitl() {
    const latest = snapshot?.latest;
    const hitl = snapshot?.hitl;
    if (!latest?.thread_id) return;
    setSaving(true);
    setError('');
    try {
      const questions = hitl?.questions || latest.questions || [];
      const resumed = await api.post('/api/flow/hitl', {
        thread_id: latest.thread_id,
        profile_id: hitl?.profile_id || latest.profile_id,
        answers: questions.map((question) => ({
          key: question.key || question.label,
          label: question.label,
          field: question.field,
          value: hitlAnswers[question.key || question.label] || question.value || '',
        })),
      });
      setSnapshot((current) => ({
        ...(current || {}),
        ...resumed,
        latest: resumed.latest || current?.latest,
        replay_results: resumed.results || resumed.replay_results,
        hitl: 'hitl' in resumed ? resumed.hitl : null,
        nodes: resumed.nodes || current?.nodes,
      }));
      setPlaybook(resumed.latest?.playbook_text || resumed.playbook || playbook);
      hitlKeyRef.current = '';
      setHitlAnswers({});
      setFollow(true);
      const nextStep = resumed.latest?.status === 'running'
        ? 'replay'
        : (resumed.latest?.status === 'applied' || resumed.latest?.current_step === 'done' ? 'done' : 'hitl');
      setWalkKey(`${latest.thread_id}:${nextStep}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function continueResume() {
    const latest = snapshot?.latest;
    if (!latest?.thread_id) return;
    setSaving(true);
    setError('');
    try {
      const continued = await api.post('/api/flow/continue-resume', {
        thread_id: latest.thread_id,
        profile_id: snapshot?.resume?.profile_id || latest.profile_id,
        resume: snapshot?.resume?.resume || undefined,
      });
      setSnapshot((current) => ({
        ...(current || {}),
        ...continued,
        latest: continued.latest || current?.latest,
        replay_results: continued.results || continued.replay_results,
        hitl: 'hitl' in continued ? continued.hitl : current?.hitl,
        resume: 'resume' in continued ? continued.resume : null,
        nodes: continued.nodes || current?.nodes,
      }));
      if (continued.hitl?.questions?.length) {
        hitlKeyRef.current = `${continued.hitl.email || ''}:${continued.hitl.profile_id || ''}:${continued.hitl.questions.map((row) => row.key || row.label).join('|')}`;
        setHitlAnswers(Object.fromEntries(continued.hitl.questions.map((row) => [
          row.key || row.label,
          displayHitlValue(row.value),
        ])));
      }
      setFollow(true);
      setWalkKey(`${latest.thread_id}:${continued.latest?.current_step || 'hitl'}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function replayOthers() {
    const latest = snapshot?.latest;
    if (!latest?.thread_id) return;
    setSaving(true);
    setError('');
    try {
      const replayed = await api.post('/api/flow/replay', {
        thread_id: latest.thread_id,
        profile_ids: replayProfileIds,
      });
      setSnapshot((current) => ({
        ...(current || {}),
        ...replayed,
        latest: replayed.latest || current?.latest,
        replay_results: replayed.results || replayed.replay_results,
        hitl: replayed.hitl || null,
      }));
      if (replayed.hitl?.questions?.length) {
        hitlKeyRef.current = `${replayed.hitl.email || ''}:${replayed.hitl.profile_id || ''}:${replayed.hitl.questions.map((row) => row.key || row.label).join('|')}`;
        setHitlAnswers(Object.fromEntries(replayed.hitl.questions.map((row) => [
          row.key || row.label,
          displayHitlValue(row.value),
        ])));
      } else {
        hitlKeyRef.current = '';
        setHitlAnswers({});
      }
      setFollow(true);
      setWalkKey(`${latest.thread_id}:${replayed.latest?.current_step || 'replay'}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flow-page">
      <div className="flow-scene">
        <div className="flow-top">
          <div className="flow-title">
            <span>Apply pipeline</span>
            <strong>{snapshot?.company || profile?.name || 'Job seeker'}</strong>
          </div>
          <p className={`flow-focus is-${snapshot?.latest?.status || 'idle'}`}>
            {focusCopy(displayNodes, snapshot?.latest)}
          </p>
        </div>
        <div className="flow-board">
          <ApplyFlowGraph
            nodes={displayNodes}
            selected={selected}
            latest={snapshot?.latest}
            onSelect={(id) => {
              setFollow(false);
              setSelected(id);
            }}
          />
        </div>
      </div>
      <ApplyFlowInspector
        nodeId={selected}
        snapshot={snapshot}
        selectedJobId={selectedJobId}
        jobUrl={jobUrl}
        jobTitle={jobTitle}
        teacherProfileId={teacherProfileId}
        replayProfileIds={replayProfileIds}
        playbook={playbook}
        saving={saving}
        error={error}
        onJobId={pickJob}
        onJobUrl={(value) => {
          setSelectedJobId('');
          setJobUrl(value);
        }}
        onJobTitle={setJobTitle}
        onTeacherProfile={pickTeacher}
        onToggleReplay={toggleReplay}
        onStart={start}
        onStopRecording={stopRecording}
        onReplay={replayOthers}
        onOpenHeaded={openHeaded}
        onPickResume={pickResume}
        pickedResume={pickedResume}
        hitlAnswers={hitlAnswers}
        onHitlAnswer={(key, value) => {
          setHitlAnswers((current) => ({ ...current, [key]: value }));
        }}
        onResumeHitl={resumeHitl}
        onContinueResume={continueResume}
      />
    </div>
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

function useFlowWalk(snapshot, walkKey, follow, setSelected) {
  const latest = snapshot?.latest;
  const target = targetFromNodes(snapshot?.nodes || { job: 'current' });
  const path = walkPath(target, latest);
  const [visible, setVisible] = useState(path[0] || 'job');
  const lastKey = useRef('');
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    const thread = walkKey || latest?.thread_id || 'idle';
    const restart = lastKey.current !== thread;
    lastKey.current = thread;
    const currentIndex = Math.max(0, path.indexOf(visibleRef.current));
    const endIndex = Math.max(0, path.indexOf(target));
    if (!restart && endIndex <= currentIndex) {
      setVisible((current) => (current === target ? current : target));
      return undefined;
    }
    let index = restart ? 0 : currentIndex;
    const first = path[index] || target;
    setVisible((current) => (current === first ? current : first));
    const timer = setInterval(() => {
      index += 1;
      if (index >= endIndex) {
        setVisible(target);
        clearInterval(timer);
        return;
      }
      setVisible(path[index]);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [target, walkKey, latest?.thread_id, latest?.mode, latest?.status]);

  useEffect(() => {
    if (!follow) return undefined;
    setSelected((current) => (current === visible ? current : visible));
    return undefined;
  }, [visible, follow, setSelected]);

  return statesFromVisible(path, visible, target, latest?.status === 'failed');
}
