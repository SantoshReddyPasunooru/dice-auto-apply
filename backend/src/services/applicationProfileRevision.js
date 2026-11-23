// Compare answer-bearing data rather than property order or derived UI metadata.
export function applicationProfileRevision(profile, answers={}) {
  const ignored=new Set(['passport','documents','updated_at','created_at','last_seen','resume_folder']);
  const canonical=value=>Array.isArray(value)?value.map(canonical):value && typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])])):value;
  return JSON.stringify(canonical({profile:Object.fromEntries(Object.entries(profile || {}).filter(([key])=>!ignored.has(key))),answers}));
}
