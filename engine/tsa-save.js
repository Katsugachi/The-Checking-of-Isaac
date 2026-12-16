// Repentance+ persistent progress, either a .dat or a browser-port slot export.
(function (root) {
  'use strict';

  const decoder = new TextDecoder();
  const chooseSave = 'Choose a persistent save such as rep+persistentgamedata1.dat or a single-slot save ZIP.';
  const invalidSave = 'The save data is incomplete. Try another copy of the persistent save.';
  const invalidZip = 'Could not read this ZIP. Extract the persistent save and load its .dat file.';

  function progress(buffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 16 || !decoder.decode(new Uint8Array(buffer, 0, 16)).startsWith('ISAACNGSAVE')) {
      throw new Error(chooseSave);
    }

    // After the 16-byte signature and pre-section word, each section has
    // an ID, byte capacity and element count. Counters may be unaligned.
    let offset = 20;
    function section(id, width) {
      if (offset + 12 > buffer.byteLength || view.getUint32(offset, true) !== id) throw new Error(invalidSave);
      const capacity = view.getUint32(offset + 4, true);
      const count = view.getUint32(offset + 8, true);
      const start = offset + 12;
      offset = start + count * width;
      if (!count || count > 65535 || count * width > capacity || offset > buffer.byteLength) throw new Error(invalidSave);
      return { start, count };
    }

    const flags = section(1, 1);
    const events = section(2, 4);
    const ach = Array.from(new Int8Array(buffer, flags.start, flags.count), value => Number(value > 0));
    const counters = Array.from({ length: events.count }, (_, i) => view.getUint32(events.start + i * 4, true));
    return { ach, counters };
  }

  function crc32(buffer) {
    let crc = 0xffffffff;
    for (const byte of new Uint8Array(buffer)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  // Read only the persistent save. Exports can also contain a run in
  // progress (gamestate), metadata, and directory entries.
  async function extractSave(buffer) {
    const view = new DataView(buffer);
    let end = buffer.byteLength - 22;
    const limit = Math.max(0, end - 65535);
    while (end >= limit && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < limit) throw new Error(invalidZip);
    const count = view.getUint16(end + 10, true);
    let offset = view.getUint32(end + 16, true);
    let entry;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error(invalidZip);
      const length = view.getUint16(offset + 28, true);
      const next = offset + 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
      if (next > end) throw new Error(invalidZip);
      const name = decoder.decode(new Uint8Array(buffer, offset + 46, length));
      if (/(^|[\\/])(?:\d{8}\.)?(?:rep[_+])?persistentgamedata[123]\.dat$/i.test(name)) {
        if (entry) throw new Error('This ZIP contains multiple saves. Extract and load the .dat for your slot.');
        entry = {
          method: view.getUint16(offset + 10, true),
          checksum: view.getUint32(offset + 16, true),
          compressed: view.getUint32(offset + 20, true),
          size: view.getUint32(offset + 24, true),
          local: view.getUint32(offset + 42, true),
        };
      }
      offset = next;
    }
    if (!entry) throw new Error(chooseSave);
    const { method, compressed, size, local } = entry;
    if (local + 30 > end || view.getUint32(local, true) !== 0x04034b50) throw new Error(invalidZip);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + compressed > end || size > 16 * 1024 * 1024) throw new Error(invalidZip);
    const bytes = buffer.slice(start, start + compressed);
    if (method !== 0 && method !== 8) throw new Error(invalidZip);
    const contents = method === 8 ? await inflate(bytes, size) : bytes;
    if (contents.byteLength !== size || crc32(contents) !== entry.checksum) throw new Error(invalidZip);
    return contents;
  }

  async function inflate(bytes, size) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const result = new Uint8Array(size);
      let written = 0;
      for await (const chunk of stream) {
        result.set(chunk, written);
        written += chunk.length;
      }
      if (written === size) return result.buffer;
    } catch {
      throw new Error(invalidZip);
    }
    throw new Error(invalidZip);
  }

  async function parse(buffer) {
    const zip = buffer.byteLength >= 4 && new DataView(buffer).getUint32(0, true) === 0x04034b50;
    return progress(zip ? await extractSave(buffer) : buffer);
  }

  const save = { parse };
  root.TSA = root.TSA || {};
  root.TSA.save = save;
  if (typeof module !== 'undefined' && module.exports) module.exports = save;
})(globalThis);
