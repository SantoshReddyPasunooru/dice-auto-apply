import { DEFAULT_LEVELS, LEVELS } from '../../constants';
import { Field } from '../ui/Field';

export function ExperienceFilter({ levels = DEFAULT_LEVELS, maxYears = 4, onChange }) {
  function toggle(value) {
    const next = levels.includes(value) ? levels.filter((item) => item !== value) : [...levels, value];
    onChange({ levels: next, maxYears });
  }

  return (
    <div className="split">
      <div className="level-filter">
        {LEVELS.map(([value, label]) => (
          <label key={value} className="check">
            <input type="checkbox" checked={levels.includes(value)} onChange={() => toggle(value)} />
            {label}
          </label>
        ))}
      </div>
      <Field label="Maximum required experience">
        <input
          type="number"
          min="0"
          max="15"
          value={maxYears}
          onChange={(event) => onChange({ levels, maxYears: Number(event.target.value) })}
        />
      </Field>
    </div>
  );
}
