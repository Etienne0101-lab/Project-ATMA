// ATMA persistent memory core — typed records with provenance.
// Types: episodic, semantic, procedural, project, decision,
// preference. Retrieval is keyword-scored today; the vector-search
// interface is reserved and labelled, not faked. Persistence is
// pluggable: pass a {load, save} adapter (file, Postgres in
// Phase 6); default is in-memory for tests and the gateway.
export const MEMORY_TYPES = [
  "episodic", "semantic", "procedural", "project", "decision", "preference",
];

export class MemoryStore {
  constructor(adapter = null) {
    this.adapter = adapter;
    this.records = adapter?.load() || [];
    this.seq = this.records.length;
  }

  add({ type, subject, predicate = "", value, source = "operator", confidence = 0.8 }) {
    if (!MEMORY_TYPES.includes(type)) throw new Error("unknown memory type: " + type);
    if (!subject || value === undefined) throw new Error("subject and value required");
    const contradictions = this.records.filter((r) =>
      r.subject === subject && r.predicate === predicate && r.value !== value);
    const record = {
      id: "mem-" + (++this.seq), type, subject, predicate, value,
      source, confidence, at: Date.now(),
      contradicts: contradictions.map((r) => r.id),
    };
    this.records.push(record);
    this.adapter?.save(this.records);
    return record;
  }

  search(query, { type = null, limit = 10 } = {}) {
    const terms = query.toLowerCase().split(/\W+/).filter(Boolean);
    return this.records
      .filter((r) => !type || r.type === type)
      .map((r) => {
        const hay = `${r.subject} ${r.predicate} ${JSON.stringify(r.value)}`.toLowerCase();
        const score = terms.filter((t) => hay.includes(t)).length;
        return { record: r, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.record.at - a.record.at)
      .slice(0, limit)
      .map((x) => x.record);
  }

  correct(id, value, source = "operator") {
    const r = this.records.find((x) => x.id === id);
    if (!r) throw new Error("unknown memory record: " + id);
    r.value = value;
    r.source = source;
    r.at = Date.now();
    r.contradicts = [];
    this.adapter?.save(this.records);
    return r;
  }

  remove(id) {
    const before = this.records.length;
    this.records = this.records.filter((r) => r.id !== id);
    this.adapter?.save(this.records);
    return this.records.length < before;
  }

  export() {
    return JSON.stringify(this.records, null, 2);
  }
}
