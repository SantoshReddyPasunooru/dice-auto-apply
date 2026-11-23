import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export function RunControls({ running, onStart, onStop, onConnect, connectLabel = 'Connect' }) {
  return (
    <div className="row">
      {onConnect ? <Button variant="ghost" onClick={onConnect}>{connectLabel}</Button> : null}
      <Button onClick={onStart} disabled={running}>Start</Button>
      <Button variant="danger" onClick={onStop} disabled={!running}>Stop</Button>
      <Badge tone={running ? 'running' : 'stopped'}>{running ? 'Running' : 'Stopped'}</Badge>
    </div>
  );
}
