// Step 1 of bin/image-test: make the user of the server in the new Mealie, in
// the group and household of the first account and without the admin flag, and
// print the environment file of the server. The password and the API key are
// random, and they end with the containers of the run.
import { randomUUID } from "node:crypto";
import { api, login, loginAsAdmin } from "./mealie.mjs";

const base = process.env.MEALIE_URL;
const version = process.env.MEALIE_VERSION;

const admin = await loginAsAdmin(base);
const about = await api(base)("GET", "/app/about");
if (`v${about.version.replace(/^v/, "")}` !== version) {
  throw new Error(`the pinned image is Mealie ${about.version}, and its tag says ${version}`);
}

const { group, household } = await admin("GET", "/users/self");
const user = { username: "mcp-test", password: randomUUID() };
await admin("POST", "/admin/users", {
  ...user,
  fullName: "MCP test",
  email: "mcp-test@example.com",
  group,
  household,
  admin: false,
});
const agent = await login(base, user);
const { token } = await agent("POST", "/users/api-tokens", { name: "image-test" });
console.log(`MEALIE_API_TOKEN=${token}`);
