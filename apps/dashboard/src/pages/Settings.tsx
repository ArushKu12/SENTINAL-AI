import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, User } from 'lucide-react';
import { useState } from 'react';

import { Button, Card, CardHeader, PageHeader } from '../components/ui';
import { settings } from '../lib/api';

export function SettingsPage() {
  const qc = useQueryClient();
  const [token, setToken] = useState(settings.token);
  const [actor, setActor] = useState(settings.actor);
  const [saved, setSaved] = useState(false);
  const input = 'h-9 w-full rounded-lg border border-line-strong bg-ink/60 px-3 text-[13px] text-white outline-none focus:border-brand/60';

  const save = () => {
    settings.token = token.trim();
    settings.actor = actor.trim();
    qc.invalidateQueries();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <>
      <PageHeader title="Settings" sub="Stored in this browser only." />
      <Card className="max-w-2xl">
        <CardHeader icon={<User className="h-4 w-4" />} title="Identity & access" />
        <div className="space-y-5 p-5">
          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-soft">
              <User className="h-3.5 w-3.5" /> Your name
            </span>
            <input className={input} value={actor} onChange={(e) => setActor(e.target.value)} />
            <span className="mt-1 block text-[11px] text-mute">Recorded as user:&lt;name&gt; on approvals, rejections and policy changes.</span>
          </label>
          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-soft">
              <KeyRound className="h-3.5 w-3.5" /> API token
            </span>
            <input className={input} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Only needed when SENTINEL_API_TOKEN is set" />
            <span className="mt-1 block text-[11px] text-mute">Sent as a bearer token to the control plane.</span>
          </label>
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={save}>
              Save
            </Button>
            {saved && <span className="text-xs text-emerald-300">Saved</span>}
          </div>
        </div>
      </Card>
    </>
  );
}
