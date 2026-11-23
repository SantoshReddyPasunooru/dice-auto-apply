import { chatDeepSeek } from './ollamaChat.js';

export async function assessRoleRelevance(resumeText, jdTitle, jdText, skills = '', { chat } = {}) {
  const talk = chat || chatDeepSeek;
  const prompt = [
    `Job title: ${jdTitle}`,
    `Job description (first 600 chars): ${String(jdText || '').slice(0, 600)}`,
    `Resume summary (first 800 chars): ${String(resumeText || '').slice(0, 800)}`,
    `Candidate skills: ${String(skills || '').slice(0, 200)}`,
    '',
    'Return ONLY JSON:',
    '{',
    '  "relevance_score": <integer 0-100>,',
    '  "job_category": "<e.g. ML Engineer>",',
    '  "resume_category": "<e.g. Frontend Developer>",',
    '  "rejection_reason": "<one sentence if score < 25, else null>",',
    '  "background_mismatch": <true ONLY for hard domain barriers — wrong engineering',
    '    discipline required (BSEE/BSME vs CS background), management/P&L role vs IC with',
    '    no people-management history, medical licence required with no credentials.',
    '    Do NOT set true for tool/stack/seniority mismatches — use relevance_score for those>,',
    '  "mismatch_reason": "<one sentence explaining the domain barrier, or null>"',
    '}',
  ].join('\n');

  try {
    const reply = await talk({
      maxTokens: 300,
      messages: [
        { role: 'system', content: 'You are a job-fit analyst. Return only valid JSON.' },
        { role: 'user', content: prompt },
      ],
    });
    const raw = String(reply?.message?.content || '');
    const json = raw.match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('no json');
    const parsed = JSON.parse(json);
    return {
      relevance_score: typeof parsed.relevance_score === 'number' ? Math.round(parsed.relevance_score) : 50,
      job_category: String(parsed.job_category || ''),
      resume_category: String(parsed.resume_category || ''),
      rejection_reason: parsed.rejection_reason ? String(parsed.rejection_reason) : null,
      background_mismatch: Boolean(parsed.background_mismatch),
      mismatch_reason: parsed.mismatch_reason ? String(parsed.mismatch_reason) : null,
    };
  } catch {
    return {
      relevance_score: 50,
      rejection_reason: null,
      job_category: '',
      resume_category: '',
      background_mismatch: false,
      mismatch_reason: null,
    };
  }
}
