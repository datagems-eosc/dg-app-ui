#!/bin/sh
set -e

echo "env.sh: Generating runtime environment..."

ENVSH_PREFIXES="${ENVSH_PREFIXES:-PUBLIC_|NEXT_PUBLIC_}"
ENVSH_OUTPUT="${ENVSH_OUTPUT:-./public/__env.js}"

if [ -f "./env.defaults.sh" ]; then
  set -a
  . ./env.defaults.sh
  set +a
fi

if [ -n "${NODE_ENV:-}" ] && [ -f ".env.${NODE_ENV}" ]; then
  set -a
  . "./.env.${NODE_ENV}"
  set +a
elif [ -f ".env.local" ]; then
  set -a
  . "./.env.local"
  set +a
elif [ -f ".env" ]; then
  set -a
  . "./.env"
  set +a
fi

mkdir -p "$(dirname "$ENVSH_OUTPUT")"

node - "$ENVSH_PREFIXES" "$ENVSH_OUTPUT" <<'NODE'
const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const [, , prefixes, output] = process.argv;
const names = Object.keys(process.env).filter(name => !name.includes("\n"));
const matched = spawnSync("grep", ["-E", "^(" + prefixes + ")"], {
  input: names.join("\n") + "\n",
  encoding: "utf8",
});
if (matched.status !== 0 && matched.status !== 1) {
  throw matched.error || new Error(matched.stderr);
}

const selected = new Set(matched.stdout.split("\n"));
const settings = Object.create(null);
for (const name of selected) {
  if (!name) continue;
  const key = name.replace(/^(NEXT_)?PUBLIC_/, "");
  const source = [`PUBLIC_${key}`, `NEXT_PUBLIC_${key}`, name].find(
    candidate => selected.has(candidate),
  );
  settings[key] = process.env[source];
}

const json = JSON.stringify(settings).replaceAll("<", "\\u003c");
writeFileSync(output, `window.__env = ${json};\n`);
NODE

echo "env.sh: Generated $ENVSH_OUTPUT"

exec "$@"
