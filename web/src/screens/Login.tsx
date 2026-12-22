import { useState } from 'preact/hooks';
import { apiUrl } from '../api/client';
import { login } from '../api/store';
import { Button, Field } from '../ui/components';

export function Login() {
  const [url, setUrl] = useState(apiUrl.get());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const askUrl = !import.meta.env.VITE_API_URL;

  async function submit() {
    setError('');
    setBusy(true);
    if (askUrl) apiUrl.set(url);
    try {
      await login(username.trim(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <form class="login" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h1>House Billing</h1>
      <p class="soft" style="margin-bottom:18px">Rent and electricity for your building</p>
      {askUrl && <Field label="Server" value={url} onInput={setUrl} placeholder="Web app link, or mock for a demo" autoCapitalize="none" />}
      <Field label="Username" value={username} onInput={setUsername} autoComplete="username" autoCapitalize="none" />
      <Field label="Password" type="password" value={password} onInput={setPassword} autoComplete="current-password" />
      {error && <p class="note" role="alert" style="margin:14px 0 0">{error}</p>}
      <Button type="submit" disabled={busy || !username || !password || (askUrl && !url)}>{busy ? 'Logging in' : 'Log in'}</Button>
    </form>
  );
}
