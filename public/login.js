document.getElementById('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const e = document.getElementById('e');
  e.hidden = true;
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: f.get('usuario'), password: f.get('password') }) });
  if (r.ok) location.href = '/';
  else { e.textContent = (await r.json().catch(() => ({}))).error || 'No se ha podido entrar'; e.hidden = false; }
});
