// A small client of the Mealie API for bin/image-test: the login, and the steps
// that no tool does (users, permissions, the privacy settings).

// The account that a new Mealie makes at its first start. bin/image-test reads
// its public default password from the Mealie image.
const ADMIN = { username: "changeme@example.com", password: process.env.MEALIE_ADMIN_PASSWORD };

export function api(base, bearer) {
  return async function call(method, path, body) {
    const headers = bearer ? { authorization: `Bearer ${bearer}` } : {};
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status}: ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) : undefined;
  };
}

export async function login(base, user) {
  const res = await fetch(`${base}/api/auth/token`, { method: "POST", body: new URLSearchParams(user) });
  if (!res.ok) throw new Error(`login: HTTP ${res.status}`);
  return api(base, (await res.json()).access_token);
}

export async function waitFor(what, attempt, seconds = 180) {
  let last;
  for (let i = 0; i < seconds; i++) {
    try {
      return await attempt();
    } catch (err) {
      last = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${what} was not ready in ${seconds} s: ${last?.message}`);
}

// The account exists only after the first migrations, so a login that works is
// the sign that Mealie is ready.
export function loginAsAdmin(base) {
  return waitFor("Mealie", () => login(base, ADMIN));
}
