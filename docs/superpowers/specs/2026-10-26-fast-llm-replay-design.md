# Fast LLM Replay

Keep Ollama driving Playwright CLI. Make each apply faster and show live progress.

## Speed

- Compact each CLI page to URL, title, and interactive controls only.
- Chat history is system prompt + bound playbook + last compact page. Old snapshots are dropped.
- System prompt asks for a batch of commands per turn.
- Ollama `POST /api/chat` uses `stream: false`, `keep_alive: 30m`, `options.temperature: 0`, `options.num_predict: 400`.

## Live progress

- HTTP replay and HITL resume return as soon as a profile is `running`.
- Each turn writes `{ turn, last_command }` onto that profile’s `replay_results` row.
- Apply Flow polling shows Applying now plus the latest command.
- Tests that await the service still use `wait: true` (default) and see the final applied/paused result.
