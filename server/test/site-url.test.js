import { test } from "node:test";
import assert from "node:assert/strict";
import { getAppUrl } from "../src/site-url.js";

test("app URL defaults to the Netlify origin in production", () => {
  const keys = ["APP_URL", "URL", "NODE_ENV"];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  try {
    delete process.env.APP_URL;
    delete process.env.URL;
    process.env.NODE_ENV = "production";

    assert.equal(getAppUrl(), "https://uni-pos26.netlify.app");
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
