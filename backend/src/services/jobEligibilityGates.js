// Matches: "5+ years", "3-5 years experience", "minimum 4 years", "at least 3 years"
const YEARS_RE = /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*)?(?:years?|yrs?)\b/gi;
const EXP_CONTEXT_RE = /experience|experienced|required|requirement|minimum|at\s+least|professional|industry/i;

export function parseRequiredYears(jdText) {
  const text = String(jdText || '');
  let max = null;
  YEARS_RE.lastIndex = 0;
  let m;
  while ((m = YEARS_RE.exec(text)) !== null) {
    const start = Math.max(0, m.index - 120);
    const end = Math.min(text.length, m.index + m[0].length + 120);
    const window = text.slice(start, end);
    if (!EXP_CONTEXT_RE.test(window)) continue;
    const val = Math.max(Number(m[1]), Number(m[2] || 0));
    if (max === null || val > max) max = val;
  }
  return max;
}

export function checkExperienceGate(person, jdText) {
  const candidateYears = Number(person?.years_experience ?? 0);
  if (candidateYears === 0) return { rejected: false, reason: null };
  const required = parseRequiredYears(jdText);
  if (required === null) return { rejected: false, reason: null };
  if (required > candidateYears + 2) {
    return {
      rejected: true,
      reason: `Requires ${required} years of experience (candidate has ${candidateYears})`,
    };
  }
  return { rejected: false, reason: null };
}

const COUNTRY_PATTERNS = [
  { name: 'United States', re: /\b(?:united\s+states|usa?|u\.s\.a?\.?)\b/i },
  { name: 'Canada',        re: /\bcanada\b/i },
  { name: 'United Kingdom', re: /\b(?:united\s+kingdom|uk|u\.k\.)\b/i },
  { name: 'India',         re: /\bindia\b/i },
  { name: 'Germany',       re: /\bgermany\b/i },
  { name: 'Australia',     re: /\baustralia\b/i },
  { name: 'Singapore',     re: /\bsingapore\b/i },
  { name: 'Ireland',       re: /\bireland\b/i },
];

const FULLY_REMOTE_RE = /\b(?:fully|100\s*%|completely|entirely)\s+remote\b/i;
const LOC_CONTEXT_RE = /location|based\s+in|must\s+be|authorized\s+to\s+work|work\s+in|reside|onsite|on-?site|hybrid|office/i;

export function parseJdCountry(jdText) {
  const text = String(jdText || '');
  if (FULLY_REMOTE_RE.test(text)) return null;
  for (const { name, re } of COUNTRY_PATTERNS) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (!m) continue;
    const start = Math.max(0, m.index - 200);
    const end = Math.min(text.length, m.index + m[0].length + 200);
    const window = text.slice(start, end);
    if (LOC_CONTEXT_RE.test(window)) return name;
  }
  return null;
}

function normalizeCountry(name) {
  return String(name || '').toLowerCase().trim();
}

export function getCandidateCountry(person) {
  // Check explicit country field from data_json first
  const dataJson = person?.data_json;
  if (dataJson) {
    let parsed = dataJson;
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch { parsed = {}; }
    }
    if (parsed?.country) {
      for (const { name, re } of COUNTRY_PATTERNS) {
        if (re.test(String(parsed.country))) return name;
      }
    }
  }
  // Fallback: check person.country directly (already parsed)
  if (person?.country) {
    for (const { name, re } of COUNTRY_PATTERNS) {
      if (re.test(String(person.country))) return name;
    }
  }
  // Fallback: scan person.location
  if (person?.location) {
    const loc = String(person.location);
    for (const { name, re } of COUNTRY_PATTERNS) {
      if (re.test(loc)) return name;
    }
  }
  return null;
}

export function checkLocationGate(person, jdText) {
  const jdCountry = parseJdCountry(jdText);
  if (!jdCountry) return { rejected: false, reason: null };
  const candCountry = getCandidateCountry(person);
  if (!candCountry) return { rejected: false, reason: null };
  if (normalizeCountry(jdCountry) !== normalizeCountry(candCountry)) {
    return {
      rejected: true,
      reason: `Job requires candidates in ${jdCountry} (candidate is in ${candCountry})`,
    };
  }
  return { rejected: false, reason: null };
}

export function runHardGates(person, jdText) {
  const expResult = checkExperienceGate(person, jdText);
  if (expResult.rejected) return expResult;
  return checkLocationGate(person, jdText);
}
