# In-process form replay

Replace the 12-turn LLM + `playwright-cli` loop with one headed Playwright page that fills the bound playbook.

## Apply

- Launch Chromium headed (`headless: false`).
- Open the playbook URL and click Apply if First Name is not visible.
- Fill each bound field: `getByLabel` / textbox, combobox option click, checkbox, `input[type=file]`.
- Submit, then confirm from URL or thank-you copy.
- Target is about one minute per profile.

## LLM

- Do not drive clicks with the model.
- Ask the model only when a dropdown option is missing.

## HITL and progress

- HITL still pauses before replay when profile fields are empty.
- Live progress writes `{ turn, last_command }` after each field.
- HTTP replay stays `wait: false` so the UI can poll while the browser is open.
