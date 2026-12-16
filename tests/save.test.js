'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { crc32, deflateRawSync } = require('node:zlib');
const { parse } = require('../engine/tsa-save.js');

// Same section sizes and unaligned counter offset as J460's slot 1.
function persistentSave() {
  const bytes = Buffer.alloc(20 + 12 + 642 + 12 + 523 * 4);
  bytes.write('ISAACNGSAVE09R  ');
  bytes.writeUInt32LE(1, 20);
  bytes.writeUInt32LE(642, 24);
  bytes.writeUInt32LE(642, 28);
  bytes[32 + 42] = 1;
  bytes[32 + 43] = 255;
  bytes.writeUInt32LE(2, 674);
  bytes.writeUInt32LE(523 * 4, 678);
  bytes.writeUInt32LE(523, 682);
  bytes.writeUInt32LE(7, 686 + 11 * 4);
  return bytes;
}

function archive(files, method = 0) {
  const entries = [];
  const directory = [];
  let offset = 0;
  for (const [name, bytes] of files) {
    const body = method === 8 ? deflateRawSync(bytes) : bytes;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    directory.push(central, Buffer.from(name));
    entries.push(local, Buffer.from(name), body);
    offset += local.length + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Uint8Array.from(Buffer.concat([...entries, ...directory, end])).buffer;
}

test('J460 exports and compressed Steam backups give the same cacheable progress as native saves', async () => {
  const bytes = persistentSave();
  const progress = await parse(bytes.buffer);
  assert.equal(progress.ach.length, 642);
  assert.equal(progress.ach[42], 1);
  assert.equal(progress.ach[43], 0);
  assert.equal(progress.counters.length, 523);
  assert.equal(progress.counters[11], 7);
  const slot = archive([
    ['gamestate1.dat', Buffer.from('run')],
    ['persistentgamedata1.dat', bytes],
    ['isaac-saves.json', Buffer.from('{}')],
  ]);
  const steam = archive([['remote/rep+persistentgamedata3.dat', bytes]], 8);
  for (const input of [slot, steam]) {
    assert.deepEqual(JSON.parse(JSON.stringify(await parse(input))), progress);
  }
});

test('a partial save, run state or ambiguous slot cannot replace saved progress', async () => {
  const bytes = persistentSave();
  await assert.rejects(parse(bytes.buffer.slice(0, -1)), /incomplete/);
  await assert.rejects(parse(archive([['gamestate1.dat', bytes]])), /persistent/);
  await assert.rejects(parse(archive([['persistentgamedata1.dat', bytes], ['rep_persistentgamedata2.dat', bytes]])), /multiple/);
  await assert.rejects(parse(archive([['persistentgamedata1.dat', bytes]]).slice(0, -22)), /ZIP/);
});

test('reject damaged achievement bytes even if the save sections are readable', async () => {
  const name = 'persistentgamedata1.dat';
  const zip = archive([[name, persistentSave()]]);
  new Uint8Array(zip)[30 + name.length + 32 + 42] ^= 1;
  await assert.rejects(parse(zip), /ZIP/);
});
