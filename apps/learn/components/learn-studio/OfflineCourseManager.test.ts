import test from "node:test";
import assert from "node:assert/strict";
import type { LearnStudioOfflineBundle } from "@peebee/shared";
import { saveCourseOffline } from "./OfflineCourseManager.js";

function createFakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createFakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  return {
    open: async (name: string) => {
      let store = stores.get(name);
      if (!store) {
        store = new Map<string, Response>();
        stores.set(name, store);
      }
      return {
        match: async (req: RequestInfo | URL) => {
          const key = typeof req === "string" ? req : req.toString();
          const hit = store!.get(key);
          return hit ? hit.clone() : undefined;
        },
        put: async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === "string" ? req : req.toString();
          store!.set(key, res.clone());
        },
      } as unknown as Cache;
    },
  } as unknown as CacheStorage;
}

function makeBundle(): LearnStudioOfflineBundle {
  return {
    version: 2,
    viewerId:"u1",
    validUntil:new Date(Date.now()+3600000).toISOString(),
    downloadedAt: new Date().toISOString(),
    mediaUrls: ["/v1/learn/media/audio_1", "/v1/learn/media/audio_2", "/v1/learn/media/cover_1"],
    requiredAudioUrls: ["/v1/learn/media/audio_1", "/v1/learn/media/audio_2"],
    course: {
      id: "lcrs_offline_1",
      creatorId: "u1",
      creatorName: "Creator",
      title: "Offline Readiness Course",
      slug: "offline-readiness-course",
      promptTopic: "Offline readiness",
      description: "Test course",
      category: "Health",
      difficulty: "Beginner",
      language: "English",
      audience: "Self",
      moduleLength: "short",
      coverImageUrl: "/v1/learn/media/cover_1",
      coverProvider: "svg",
      safetyDisclaimer: "",
      status: "ready",
      visibility: "private",
      priceAmount: 0,
      certificatePriceAmount: 0,
      currency: "UGX",
      monetizationType: "free",
      platformFeePct: 15,
      llmProviderUsed: "mock",
      ratingAvg: 0,
      ratingCount: 0,
      enrollCount: 1,
      moduleCount: 1,
      lessonCount: 2,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isOwner: true,
      hasAccess: true,
      canClaimCertificate: true,
      finalExam: null,
      certificate: null,
      modules: [
        {
          id: "lmod_1",
          courseId: "lcrs_offline_1",
          title: "Module 1",
          summary: "",
          orderIndex: 0,
          lessons: [
            {
              id: "lles_1",
              moduleId: "lmod_1",
              courseId: "lcrs_offline_1",
              title: "Lesson 1",
              orderIndex: 0,
              lessonType: "slides",
              content: { slides: [], studyNotes: "" },
              audioScript: "Script 1",
              audioUrl: "/v1/learn/media/audio_1",
              audioProvider: "kokoro-onnx",
              narrationRequired: true,
              narrationStatus: "ready",
              narrationPlayable: true,
              transcriptText: "Script 1",
              transcriptProvider: "mock",
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 5,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: null,
            },
            {
              id: "lles_2",
              moduleId: "lmod_1",
              courseId: "lcrs_offline_1",
              title: "Lesson 2",
              orderIndex: 1,
              lessonType: "slides",
              content: { slides: [], studyNotes: "" },
              audioScript: "Script 2",
              audioUrl: "/v1/learn/media/audio_2",
              audioProvider: "kokoro-onnx",
              narrationRequired: true,
              narrationStatus: "ready",
              narrationPlayable: true,
              transcriptText: "Script 2",
              transcriptProvider: "mock",
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 5,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: null,
            },
          ],
        },
      ],
    },
  };
}

test("Offline download refuses Ready offline when connection drops mid-audio and succeeds on retry without re-fetching cached audio", async () => {
  const storage = createFakeStorage();
  const caches = createFakeCaches();
  const fetchedUrls: string[] = [];
  let dropAudio2 = true;

  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    fetchedUrls.push(url);
    if (url.endsWith("/audio_2") && dropAudio2) {
      throw new Error("Simulated weak-connection drop");
    }
    return new Response(new Uint8Array([0x49, 0x44, 0x33, 0x01, 0x02, 0x03]), {
      status: 200,
      headers: { "Content-Type": url.includes("cover") ? "image/webp" : "audio/mpeg" },
    });
  };

  const bundle = makeBundle();
  const resolveUrl = (p: string) => `https://api.peebee.test${p}`;

  // 1) First attempt drops on audio_2 -> MUST NOT say Ready offline
  const first = await saveCourseOffline(bundle, resolveUrl, {
    fetchImpl: fakeFetch,
    cachesImpl: caches,
    storageImpl: storage,viewerId:"u1",
  });
  assert.equal(first.ok, false);
  assert.equal(first.readyOffline, false);
  assert.equal(first.savedAudioCount, 1);
  assert.equal(first.requiredAudioCount, 2);
  assert.deepEqual(first.failedAudioUrls, ["/v1/learn/media/audio_2"]);
  assert.match(first.message, /Retry download/i);
  assert.ok(!first.message.includes("Ready offline"));
  assert.equal(storage.getItem("peebee_learn_offline_v2:u1:lcrs_offline_1"), null);

  // 2) Retry after connection recovers -> reuses cached audio_1, downloads only audio_2, says Ready offline
  dropAudio2 = false;
  const fetchedBeforeRetry = fetchedUrls.length;
  const second = await saveCourseOffline(bundle, resolveUrl, {
    fetchImpl: fakeFetch,
    cachesImpl: caches,
    storageImpl: storage,viewerId:"u1",
  });
  assert.equal(second.ok, true);
  assert.equal(second.readyOffline, true);
  assert.equal(second.savedAudioCount, 2);
  assert.equal(second.requiredAudioCount, 2);
  assert.match(second.message, /Ready offline/i);

  const retryFetches = fetchedUrls.slice(fetchedBeforeRetry);
  assert.deepEqual(retryFetches, ["https://api.peebee.test/v1/learn/media/audio_2"]);
  assert.ok(storage.getItem("peebee_learn_offline_v2:u1:lcrs_offline_1"));
});

test("offline downloads fail closed for a different account, expired or legacy permit",async()=>{
  const storage=createFakeStorage(),caches=createFakeCaches(),bundle=makeBundle();
  const fetchImpl:typeof fetch=async()=>{throw new Error("Must not download without entitlement");};
  const deps={storageImpl:storage,cachesImpl:caches,fetchImpl,viewerId:"other"};
  assert.equal((await saveCourseOffline(bundle,u=>u,deps)).readyOffline,false);
  assert.equal((await saveCourseOffline({...bundle,validUntil:new Date(Date.now()-1000).toISOString()},u=>u,{...deps,viewerId:"u1"})).readyOffline,false);
  assert.equal((await saveCourseOffline({...bundle,version:1},u=>u,{...deps,viewerId:"u1"})).readyOffline,false);
  assert.deepEqual(storage.dump(),{});
});

test("protected visual and audio downloads use fresh grants but store only canonical cache keys",async()=>{
 const storage=createFakeStorage(),caches=createFakeCaches(),bundle=makeBundle();
 const requests:string[]=[];
 const resolve=(u:string)=>`https://api.peebee.test${u}`;
 const signed=async(u:string)=>resolve(u)+"?grant=temporary";
 const result=await saveCourseOffline(bundle,resolve,{storageImpl:storage,cachesImpl:caches,viewerId:"u1",
   authorizeAudio:signed,authorizeVisual:signed,fetchImpl:async u=>{requests.push(String(u));return new Response(new Uint8Array([1,2,3]));}});
 assert.equal(result.readyOffline,true);
 assert.equal(result.savedImageCount,1);
 assert.ok(requests.every(u=>u.endsWith("?grant=temporary")));
 const bucket=await caches.open("peebee-learn-offline-v2:u1:lcrs_offline_1");
 assert.ok(await bucket.match(resolve("/v1/learn/media/cover_1")));
 assert.equal(await bucket.match(await signed("/v1/learn/media/cover_1")),undefined);
 assert.ok(!JSON.stringify(storage.dump()).includes("grant=temporary"));
});
