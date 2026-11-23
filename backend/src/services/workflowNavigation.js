// Shared by discovery and execution so an observed option cannot disappear in the executor.
export const WORKFLOW_NAVIGATION = {
  save_continue: { pattern: '^save\\s+and\\s+continue$', label: 'Save and Continue — use the current reviewed answers' },
  next_page: { pattern: '^next(?:\\s+step)?$', label: 'Next page — use the current reviewed answers' },
  previous_page: { pattern: '^back$|^previous(?:\\s+step)?$', label: 'Go back to the previous page' },
};
