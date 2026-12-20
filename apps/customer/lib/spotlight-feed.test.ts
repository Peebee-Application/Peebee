import test from "node:test";
import assert from "node:assert/strict";
import { appendUnique, readSpotlightPages, settleSpotlightSources } from "./spotlight-feed";

test("Stream paging preserves first ranked occurrence and filters after each page", async () => {
  const requests: number[] = [];
  const result = await readSpotlightPages(async (cursor) => {
    requests.push(cursor);
    return cursor === 0
      ? { posts: [{ id: "following" }, { id: "other" }], nextCursor: 10 }
      : { posts: [{ id: "following" }, { id: "next" }, { id: "next" }], nextCursor: null };
  }, ({ id }) => id !== "other", 0, 5);

  assert.deepEqual(requests, [0, 10]);
  assert.deepEqual(result.posts.map(({ id }) => id), ["following", "next"]);
  assert.equal(result.nextCursor, null);
  assert.deepEqual(appendUnique(result.posts, [{ id: "next" }, { id: "last" }]).map(({ id }) => id), ["following", "next", "last"]);
});

test("Stream stops paging when the service repeats a cursor", async () => {
  let requests = 0;
  const result = await readSpotlightPages(async () => {
    requests++;
    return { posts: [{ id: "one" }], nextCursor: 20 };
  }, () => true, 20, 5);

  assert.equal(requests, 1);
  assert.equal(result.nextCursor, null);
});

test("a post feed failure does not erase the marketplace and differs from a valid empty feed", async () => {
  const stores = [{ id: "store-one" }];
  const partial = await settleSpotlightSources(Promise.reject(new Error("offline")), Promise.resolve(stores));
  assert.equal(partial.posts, null);
  assert.equal(partial.postsFailed, true);
  assert.deepEqual(partial.stores, stores);
  assert.equal(partial.storesFailed, false);

  const empty = await settleSpotlightSources(Promise.resolve({ posts: [], nextCursor: null }), Promise.resolve([]));
  assert.equal(empty.postsFailed, false);
  assert.deepEqual(empty.posts?.posts, []);
  assert.deepEqual(empty.stores, []);
});
