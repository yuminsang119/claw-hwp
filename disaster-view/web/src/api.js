async function json(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  config: () => fetch('/api/config').then(json),
  token: () => fetch('/api/token').then(json),
  cameras: () => fetch('/api/cameras').then(json),
  events: () => fetch('/api/events').then(json),
  createEvent: (body) =>
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(json),
  closeEvent: (id) => fetch(`/api/events/${id}/close`, { method: 'POST' }).then(json),
  watchCamera: (id) =>
    fetch(`/api/cameras/${id}/watch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).then(json),
};

export function subscribeStream(onData) {
  const source = new EventSource('/api/stream');
  source.onmessage = (msg) => {
    try {
      onData(JSON.parse(msg.data));
    } catch { /* ignore */ }
  };
  return source;
}
