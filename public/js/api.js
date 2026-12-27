// Calls to the backend. The dashboard only asks; every rule is enforced on the server.

export async function get(path) {
  return read(await fetch(`/api${path}`));
}

export async function post(path, body = {}) {
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  return read(await fetch(`/api${path}`, options));
}

async function read(response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}
