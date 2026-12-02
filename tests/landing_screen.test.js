import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("landing screen template exists and contains valid structure without feature cards", () => {
  const landingHtml = fs.readFileSync(
    path.resolve("public/screens/landing.html"),
    "utf8",
  );

  assert.equal(
    landingHtml.includes("feature-card"),
    false,
    "Should not include .feature-card",
  );

  assert.ok(
    landingHtml.includes("paper-wobbly-line"),
    "Must include SVG filter paper-wobbly-line",
  );

  assert.equal(
    landingHtml.includes("street-roots-canvas"),
    false,
    "Should not include #street-roots-canvas",
  );
  assert.equal(
    landingHtml.includes("game-preview-stage"),
    false,
    "Should not include .game-preview-stage",
  );

  assert.ok(
    landingHtml.includes("hero-play-btn"),
    "Must include #hero-play-btn",
  );
  assert.ok(
    landingHtml.includes("hero-room-btn"),
    "Must include #hero-room-btn",
  );
  assert.ok(
    landingHtml.includes("landing-legal-btn"),
    "Must include #landing-legal-btn",
  );
  assert.ok(
    landingHtml.includes("landing-support-btn"),
    "Must include #landing-support-btn",
  );
});
