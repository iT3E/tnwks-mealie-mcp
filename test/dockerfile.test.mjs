// Checks that need no Docker: the pins, the settings and the tool list.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const dockerfile = read("Dockerfile");

test("each base image is pinned by digest", () => {
  const froms = dockerfile.split("\n").filter((line) => line.startsWith("FROM "));
  assert.equal(froms.length, 2);
  for (const line of froms) assert.match(line, /@sha256:[0-9a-f]{64}( |$)/);
});

test("the upstream source is pinned by commit", () => {
  assert.match(dockerfile, /^ARG UPSTREAM_VERSION=v\d+\.\d+\.\d+$/m);
  assert.match(dockerfile, /^ARG UPSTREAM_COMMIT=[0-9a-f]{40}$/m);
  assert.match(dockerfile, /^ADD https:\/\/github\.com\/daften\/mealie-mcp\.git#\$\{UPSTREAM_COMMIT\} /m);
});

test("the image serves HTTP on port 3000 as a user that is not root", () => {
  const command = dockerfile.split("\n").find((line) => line.startsWith("CMD "));
  const [, , ...args] = JSON.parse(command.slice(4));
  assert.deepEqual(args, ["--transport", "http", "--host", "0.0.0.0", "--port", "3000"]);
  assert.match(dockerfile, /^USER 1000:1000$/m);
});

test("the image turns each tool on", () => {
  assert.match(dockerfile, /^ {4}MCP_PRESET=full$/m);
  assert.doesNotMatch(dockerfile, /(MCP_GROUPS|MCP_READ_ONLY)=/);
});

test("tools.json has 60 names, sorted, each once", () => {
  const tools = JSON.parse(read("tools.json"));
  assert.equal(tools.length, 60);
  assert.deepEqual(tools, [...new Set(tools)].sort());
});

test("the Mealie of the image test is pinned by version and digest", () => {
  const pin = /^mealie_image=ghcr\.io\/mealie-recipes\/mealie:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/m;
  assert.match(read("bin/image-test"), pin);
});
