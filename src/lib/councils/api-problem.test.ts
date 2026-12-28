import { expect, it } from "vitest";
import { apiProblem, isUncharged } from "./api-problem.ts";

it("says what the service refused, never that the PDF couldn't be opened when it was the limit", () => {
  const limit = apiProblem(Object.assign(new Error('400 {"error":{"message":"You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."}}'), { status: 400 }));
  expect(limit).toMatch(/spending limit in the Anthropic Console.*until 1 January 2027/);
  // A failed call keeps only its message.
  expect(apiProblem(new Error("529 overloaded"))).toMatch(/busy/);
  expect(apiProblem({ status: 401 })).toMatch(/key/);
  expect(apiProblem(new Error("413 request too large"))).toMatch(/too big/);
  expect(apiProblem(new Error("400 Could not process PDF"))).toMatch(/clearer copy/);
  expect(apiProblem(new Error("socket hang up"))).toMatch(/couldn't be reached/);
  for (const s of [429, 500, 401, 413, 400, 0]) expect(isUncharged(apiProblem({ status: s, message: "" })), String(s)).toBe(true);
  expect([isUncharged(limit), isUncharged("Claude didn't answer. Try again."), isUncharged(null)]).toEqual([true, false, false]);
});
