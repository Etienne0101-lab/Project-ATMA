import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchSource, gradeClaim, researchObjective, formatCitations,
  ingestDocument, imageMetadata, audioMetadata, imageContentPart,
  transcriptionRequest, MemoryStore,
} from "../index.mjs";

const page = (title, body) => ({
  ok: true, status: 200,
  headers: { get: () => "text/html" },
  arrayBuffer: async () => Buffer.from(
    `<html><head><title>${title}</title><script>evil()</script></head><body>${body}</body></html>`),
});

test("fetchSource: provenance, hash, script stripping", async () => {
  const s = await fetchSource("https://example.com/a",
    { fetchImpl: async () => page("Doc A", "<p>Gateway tokens expire.</p>") });
  assert.equal(s.title, "Doc A");
  assert.match(s.text, /Gateway tokens expire/);
  assert.ok(!s.text.includes("evil"));
  assert.equal(s.hash.length, 64);
  await assert.rejects(fetchSource("ftp://x", { fetchImpl: async () => page("", "") }),
    /http/);
});

test("gradeClaim: independence raises, contradiction caps", () => {
  const two = gradeClaim({ claim: "x", evidence: [
    { url: "https://a.com/1", stance: "supports" },
    { url: "https://b.com/2", stance: "supports" }] });
  assert.equal(two.confidence, 0.8);
  const contra = gradeClaim({ claim: "x", evidence: [
    { url: "https://a.com/1", stance: "supports" },
    { url: "https://b.com/2", stance: "supports" },
    { url: "https://c.com/3", stance: "contradicts" }] });
  assert.equal(contra.confidence, 0.5);
  assert.equal(contra.contradicted, true);
});

test("researchObjective: cited claims kept, bad citations rejected", async () => {
  const fetchImpl = async (url) => page(url, `<p>Evidence from ${url}</p>`);
  const memory = new MemoryStore();
  const r = await researchObjective("gateway token lifetime", {
    searchImpl: async () => [{ url: "https://a.com/x" }, { url: "https://b.com/y" }],
    askModel: async () => JSON.stringify([
      { claim: "Tokens expire", evidence: [
        { source: 0, stance: "supports", quote: "Evidence" },
        { source: 1, stance: "contradicts", quote: "Evidence" }] },
      { claim: "Fabricated", evidence: [{ source: 9, stance: "supports" }] },
    ]),
    fetchImpl, memory,
  });
  assert.equal(r.claims.length, 1);
  assert.equal(r.rejectedClaims, 1);
  assert.equal(r.contradicted, 1);
  assert.match(formatCitations(r), /CONTRADICTED/);
  assert.equal(memory.search("Tokens expire").length, 1);
  await assert.rejects(researchObjective("x", {}), /no simulated research/);
});

test("multimodal: documents, png/wav headers, payload builders", () => {
  const csv = ingestDocument("data.csv", "a,b\n1,2\n3,4\n");
  assert.equal(csv.rowCount, 2);
  assert.throws(() => ingestDocument("x.pdf", "..."), /not claimed/);

  const png = Buffer.alloc(33);
  png.write("PNG", 1, "ascii");
  png.writeUInt32BE(640, 16); png.writeUInt32BE(480, 20);
  assert.deepEqual(
    (({ format, width, height }) => ({ format, width, height }))(imageMetadata(png)),
    { format: "png", width: 640, height: 480 });
  const part = imageContentPart(png);
  assert.match(part.image_url.url, /^data:image\/png;base64,/);

  const wav = Buffer.alloc(44 + 16000);
  wav.write("RIFF", 0, "ascii"); wav.write("WAVE", 8, "ascii");
  wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
  wav.writeUInt16LE(16, 34); wav.writeUInt32LE(16000, 40);
  assert.equal(audioMetadata(wav).seconds, 1);

  const spec = transcriptionRequest({ baseUrl: "https://api.kindo.ai/v1" });
  assert.equal(spec.url, "https://api.kindo.ai/v1/audio/transcriptions");
});
