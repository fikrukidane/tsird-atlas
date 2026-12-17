#!/usr/bin/env node
/* Fixed read-only-status client for the guarded HLS runner workflow. */
"use strict";

const runner = process.argv[2];
if (!runner || !/^https?:\/\/[^/]+$/.test(runner)) {
  console.error("Usage: tsird-hls-ndmi-runner-client-v1.js http://runner:8090");
  process.exit(64);
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function request(path, options = {}) {
  const response = await fetch(`${runner}${path}`, options);
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); } catch { throw new Error(`Runner returned non-JSON HTTP ${response.status}`); }
  if (!response.ok) throw new Error(`Runner returned HTTP ${response.status}`);
  return payload;
}

async function main() {
  const started = await request("/runs/hls-ndmi-monthly-full/development-test", {method: "POST"});
  if (!started || typeof started.job_id !== "string" || !started.job_id) throw new Error("Runner response has no job_id");

  // 2160 one-minute polls preserve the runner's documented 36-hour bound.
  for (let poll = 0; poll < 2160; poll += 1) {
    const status = await request(`/runs/${encodeURIComponent(started.job_id)}`);
    const state = String(status && status.status || "unknown");
    if (state === "development" || state === "degraded") {
      console.log(`HLS acquisition completed with state: ${state}`);
      return;
    }
    if (state === "failed") throw new Error("HLS acquisition failed; existing public release was not changed.");
    if (state !== "queued" && state !== "running") throw new Error(`Unexpected HLS runner state: ${state}`);
    await sleep(60_000);
  }
  throw new Error("HLS acquisition exceeded the 36-hour polling window; existing public release was not changed.");
}

main().catch((error) => { console.error(`ERROR: ${error.message}`); process.exit(1); });
