// Minimal TL codec driven by a bundled api.tl schema. It lets single requests use
// a newer layer than the one GramJS ships with, without replacing the library.
import fs from "node:fs";

const SCHEMA = new URL("./schema/api-237.tl", import.meta.url);
const VECTOR = 0x1cb5c415, TRUE = 0x997275b5, FALSE = 0xbc799737;
export const LAYER = 237;

const byName = new Map(), byId = new Map(), methods = new Map(), types = new Set();
let section = byName;
for (const raw of fs.readFileSync(SCHEMA, "utf8").split("\n")) {
  const line = raw.trim();
  if (line === "---functions---") section = methods;
  else if (line === "---types---") section = byName;
  const m = line.match(/^([\w.]+)#([0-9a-f]+)\s*(.*?)\s*=\s*([\w.<> ]+);/);
  if (!m || m[3].includes("{")) continue;
  const def = { name: m[1], id: parseInt(m[2], 16) >>> 0, result: m[4].trim(), params: [] };
  for (const token of m[3].split(/\s+/).filter(Boolean)) {
    const [, name, flag, bit, type] = token.match(/^(\w+):(?:(\w+)\.(\d+)\?)?(.+)$/);
    def.params.push({ name, flag, bit: Number(bit), type });
  }
  section.set(def.name, def);
  if (section === byName) { byId.set(def.id, def); types.add(def.result); }
}

export class Writer {
  parts = [];
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(Number(v) >>> 0); this.parts.push(b); }
  long(v) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt.asIntN(64, BigInt(v))); this.parts.push(b); }
  bytes(v) {
    const b = Buffer.from(v);
    const head = b.length < 254 ? Buffer.from([b.length]) : Buffer.from([254, b.length & 255, (b.length >> 8) & 255, b.length >> 16]);
    this.parts.push(head, b, Buffer.alloc((4 - ((head.length + b.length) % 4)) % 4));
  }
  value(type, v) {
    const vector = type.match(/^([Vv])ector<(.+)>$/);
    if (vector) {
      if (vector[1] === "V") this.u32(VECTOR);
      this.u32(v.length);
      for (const item of v) this.value(vector[2], item);
    } else if (type === "int" || type === "#") this.u32(v);
    else if (type === "long") this.long(v);
    else if (type === "double") { const b = Buffer.alloc(8); b.writeDoubleLE(v); this.parts.push(b); }
    else if (type === "string" || type === "bytes") this.bytes(v);
    else if (type === "int128" || type === "int256") this.parts.push(Buffer.from(v));
    else if (type === "Bool") this.u32(v ? TRUE : FALSE);
    else this.object(v, byName);
  }
  object(o, from) {
    const def = from.get(o._);
    if (!def) throw new Error("Unknown TL constructor " + o._);
    this.u32(def.id);
    for (const p of def.params) {
      if (p.type === "#") {
        this.u32(def.params.reduce((f, q) => (q.flag === p.name && (q.type === "true" ? o[q.name] : o[q.name] !== undefined) ? f | (1 << q.bit) : f), 0));
      } else if (p.flag) {
        if (p.type !== "true" && o[p.name] !== undefined) this.value(p.type, o[p.name]);
      } else {
        if (o[p.name] === undefined) throw new Error(`${o._}.${p.name} is required`);
        this.value(p.type, o[p.name]);
      }
    }
    return this;
  }
  done() { return Buffer.concat(this.parts); }
}

export class Reader {
  constructor(buffer) { this.b = Buffer.from(buffer); this.at = 0; }
  u32() { const v = this.b.readUInt32LE(this.at); this.at += 4; return v; }
  take(n) { const v = this.b.subarray(this.at, this.at + n); this.at += n; return v; }
  bytes() {
    let n = this.b[this.at], head = 1;
    if (n === 254) { n = this.b.readUIntLE(this.at + 1, 3); head = 4; }
    this.at += head;
    const v = this.take(n);
    this.at += (4 - ((head + n) % 4)) % 4;
    return v;
  }
  value(type) {
    const vector = type.match(/^([Vv])ector<(.+)>$/);
    if (vector) {
      if (vector[1] === "V" && this.u32() !== VECTOR) throw new Error("Vector expected");
      return Array.from({ length: this.u32() }, () => this.value(vector[2]));
    }
    switch (type) {
      case "#": return this.u32();
      case "int": return this.u32() | 0;
      case "long": { const v = this.b.readBigInt64LE(this.at); this.at += 8; return v; }
      case "double": { const v = this.b.readDoubleLE(this.at); this.at += 8; return v; }
      case "string": return this.bytes().toString("utf8");
      case "bytes": return Buffer.from(this.bytes());
      case "int128": return Buffer.from(this.take(16));
      case "int256": return Buffer.from(this.take(32));
      case "Bool": return this.u32() === TRUE;
      default: return this.object();
    }
  }
  object() {
    const id = this.u32(), def = byId.get(id);
    if (!def) throw new Error(`Unknown TL constructor 0x${id.toString(16)} at ${this.at - 4}`);
    const o = { _: def.name }, flags = {};
    for (const p of def.params) {
      if (p.type === "#") flags[p.name] = this.u32();
      else if (!p.flag) o[p.name] = this.value(p.type);
      else if (flags[p.flag] & (1 << p.bit)) o[p.name] = p.type === "true" ? true : this.value(p.type);
    }
    return o;
  }
}

/** Wrap a request object {_: "messages.sendMessage", ...} so that GramJS can send it with the newer layer.
 * Telegram accepts a layer change only together with initConnection, so its parameters are repeated here. */
export function modernRequest(call, init) {
  const def = methods.get(call._);
  if (!def) throw new Error("Unknown TL method " + call._);
  const w = new Writer();
  w.u32(0xda9b0d0d);
  w.u32(LAYER);
  w.u32(0xc1cd5ea9);
  w.u32(0);
  w.u32(init.apiId);
  for (const k of ["deviceModel", "systemVersion", "appVersion", "systemLangCode", "langPack", "langCode"]) w.bytes(init[k] || "");
  const data = w.object(call, methods).done();
  return {
    classType: "request",
    className: call._,
    async resolve() {},
    getBytes: () => data,
    readResult: (reader) => ({ value: new Reader(reader.getBuffer()).value(def.result) }),
  };
}

export const stats = { constructors: byName.size, methods: methods.size };
