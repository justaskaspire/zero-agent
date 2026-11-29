import test from "node:test";
import assert from "node:assert/strict";
import { selectRelevantMemories } from "../memory-retrieval.js";

const memories = [
  { id: "1", category: "note", content: "User is learning satellite installation.", created_at: 100 },
  { id: "2", category: "project", content: "ZERO AGENT browser automation and research.", created_at: 200 },
  { id: "3", category: "goal", content: "Improve English conversation skills.", created_at: 300 },
  { id: "4", category: "note", content: "Build BandWatch LTE monitoring app.", created_at: 400 }
];

test("memory retrieval ranks query-overlapping project context first", () => {
  const result = selectRelevantMemories(memories, "ZERO AGENT browser research");
  assert.equal(result[0].id, "2");
});

test("memory retrieval uses recency as a tie breaker and respects limit", () => {
  const result = selectRelevantMemories(memories, "unrelated words", 2);
  assert.equal(result.length, 2);
  assert.equal(result[0].id, "3");
  assert.equal(result[1].id, "4");
});

test("memory retrieval safely handles empty and malformed inputs", () => {
  assert.deepEqual(selectRelevantMemories(null, "test"), []);
  assert.deepEqual(selectRelevantMemories([{ content: "" }], "test"), []);
  assert.equal(selectRelevantMemories(memories, "test", 0).length, 1);
});
