/*
 * .blend ファイルの入れ物を読む。中身の意味(メッシュやマテリアル)は scene.js が扱う。
 *
 *   const file = await Blend.parse(arrayBuffer)   // zstd / gzip の圧縮も解く
 *   file.version                            // 例: 503 (= Blender 5.3)
 *   file.ids('OB')                          // オブジェクトのデータブロックを順に返す
 *   ob.get('loc'), ob.ref('data')           // 項目の値、ポインタの先
 *
 * .blend には、保存した Blender の構造体の定義(SDNA)が入っている。項目の位置は必ずそこから引くので、
 * 版によって構造体が変わっても、項目の名前が同じなら読める。
 */
(function (root) {
  'use strict';

  /** 画面にそのまま出せるエラー。message は i18n.js の辞書の鍵、values は差し込む値。 */
  class BlendError extends Error {
    constructor(message, ...values) { super(message); this.values = values; }
  }

  const ascii = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end));
  const utf8 = new TextDecoder();

  async function decompress(bytes) {
    try {
      if (bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd) return root.fzstd.decompress(bytes);
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) { // Blender 2.x の圧縮
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
    } catch (e) {
      throw new BlendError('The compressed data is broken: {0}', e.message);
    }
    return bytes;
  }

  /** ファイルの先頭。Blender 5.0 からは、4GBを超えるブロックを書ける17バイトの形になった。 */
  function readHeader(bytes) {
    if (bytes.length < 12 || ascii(bytes, 0, 7) !== 'BLENDER') throw new BlendError('This is not a .blend file.');
    const mark = String.fromCharCode(bytes[7]);
    if (mark === '_' || mark === '-') {
      if (bytes[8] !== 0x76) throw new BlendError('Big-endian .blend files are not supported.');
      return { size: 12, pointer: mark === '-' ? 8 : 4, large: false, version: Number(ascii(bytes, 9, 12)) };
    }
    const size = Number(ascii(bytes, 7, 9)), format = Number(ascii(bytes, 10, 12));
    if (size !== 17 || format !== 1) throw new BlendError('This .blend format is newer than this viewer supports.');
    return { size, pointer: 8, large: true, version: Number(ascii(bytes, 13, 17)) };
  }

  /** 構造体の1個分。offset はファイル全体での位置。 */
  class View {
    constructor(file, struct, offset, block) { this.file = file; this.struct = struct; this.offset = offset; this.block = block; }

    has(name) { return this.struct.fields.has(name); }

    /** ID(データブロック)の名前。先頭2文字は種類の記号なので除く。 */
    get name() { return this.get('id').get('name').slice(2); }

    /** 数値、文字列、数値の配列、または入れ子の構造体。無い項目は undefined。 */
    get(name) {
      const field = this.struct.fields.get(name);
      return field && this.file.read(field, this.offset + field.offset, this.block);
    }

    /** ポインタの先の構造体。空、またはファイルに無ければ null。type は、ポインタの型が void* のときに指定する。 */
    ref(name, type) {
      const block = this.target(name);
      return block ? this.file.view(block, 0, type) : null;
    }

    /** ポインタの先のブロック。 */
    target(name) {
      const pointer = this.get(name);
      return pointer ? this.file.find(pointer, this.block) : null;
    }

    /** ListBase(双方向リスト)の中身。壊れたリストで止まらないよう、同じ要素に戻ったら終える。 */
    list(name) {
      const items = [], seen = new Set();
      let item = this.get(name)?.ref('first');
      while (item && !seen.has(item.offset)) {
        seen.add(item.offset);
        items.push(item);
        item = item.get('next') === undefined ? item.get('modifier')?.ref('next') : item.ref('next');
      }
      return items;
    }

    /** ポインタの先を、構造体の配列として返す。 */
    array(name, count, type) {
      const block = this.target(name);
      if (!block) return [];
      const size = this.file.struct(type || block.struct).size;
      const n = Math.min(count, Math.floor(block.length / size));
      return Array.from({ length: n }, (_, i) => this.file.view(block, i * size, type));
    }
  }

  class BlendFile {
    constructor(bytes) {
      this.bytes = bytes;
      this.data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const header = readHeader(bytes);
      this.pointerSize = header.pointer;
      this.version = header.version;
      this.readBlocks(header);
    }

    readBlocks({ size, large }) {
      const { data, bytes } = this;
      const headSize = large ? 32 : this.pointerSize + 16;
      this.owners = [];       // データブロックごとの、ID 本体と付属データ
      this.idByPointer = new Map();
      let at = size, dna = null, owner = null;
      while (at + headSize <= bytes.length) {
        const code = ascii(bytes, at, at + 4).replace(/\0+$/, '');
        if (code === 'ENDB') break;
        const block = { code, offset: at + headSize };
        if (large) {
          block.struct = data.getInt32(at + 4, true);
          block.pointer = data.getBigUint64(at + 8, true);
          block.length = Number(data.getBigInt64(at + 16, true));
          block.count = Number(data.getBigInt64(at + 24, true));
        } else {
          block.length = data.getInt32(at + 4, true);
          block.pointer = this.pointerAt(at + 8);
          block.struct = data.getInt32(at + 8 + this.pointerSize, true);
          block.count = data.getInt32(at + 12 + this.pointerSize, true);
        }
        if (block.length < 0 || block.offset + block.length > bytes.length) throw new BlendError('The file is broken or cut off partway.');
        if (code === 'DNA1') dna = block;
        else if (code === 'DATA') { if (owner) { block.owner = owner; owner.data.push(block); } }
        else {
          owner = { block, data: [], map: null };
          block.owner = owner;
          this.owners.push(owner);
          this.idByPointer.set(block.pointer, block);
        }
        at = block.offset + block.length;
      }
      if (!dna) throw new BlendError('The file is broken or cut off partway.');
      this.readDna(dna);
    }

    pointerAt(offset) {
      return this.pointerSize === 8 ? this.data.getBigUint64(offset, true) : BigInt(this.data.getUint32(offset, true));
    }

    readDna(block) {
      const { data, bytes } = this, start = block.offset;
      let at = start;
      const expect = (tag) => {
        at = start + Math.ceil((at - start) / 4) * 4;
        if (ascii(bytes, at, at + 4) !== tag) throw new BlendError('The file is broken or cut off partway.');
        at += 4;
      };
      const strings = () => {
        const count = data.getInt32(at, true), out = [];
        at += 4;
        for (let i = 0; i < count; i++) {
          const end = bytes.indexOf(0, at);
          out.push(ascii(bytes, at, end));
          at = end + 1;
        }
        return out;
      };
      expect('SDNA');
      expect('NAME');
      const names = strings();
      expect('TYPE');
      const types = strings();
      expect('TLEN');
      const sizes = types.map((_, i) => data.getUint16(at + i * 2, true));
      at += types.length * 2;
      expect('STRC');
      this.structs = [];
      this.structByName = new Map();
      const count = data.getInt32(at, true);
      at += 4;
      for (let i = 0; i < count; i++) {
        const type = data.getUint16(at, true), fieldCount = data.getUint16(at + 2, true);
        at += 4;
        const fields = new Map();
        let offset = 0;
        for (let f = 0; f < fieldCount; f++, at += 4) {
          const fieldType = data.getUint16(at, true), full = names[data.getUint16(at + 2, true)];
          const pointer = full.startsWith('*') || full.startsWith('(');
          const dims = [...full.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
          const length = dims.reduce((a, b) => a * b, 1);
          const size = pointer ? this.pointerSize : sizes[fieldType];
          fields.set(full.replace(/^[(*]+|\).*$|\[.*$/g, ''), { type: types[fieldType], offset, pointer, length, array: dims.length > 0, size });
          offset += size * length;
        }
        const struct = { name: types[type], size: sizes[type], fields };
        this.structs.push(struct);
        this.structByName.set(struct.name, struct);
      }
    }

    struct(key) { return typeof key === 'number' ? this.structs[key] : this.structByName.get(key); }

    read(field, offset, block) {
      const { data } = this;
      if (field.type === 'char' && field.array && !field.pointer) {
        const text = this.bytes.subarray(offset, offset + field.length), end = text.indexOf(0);
        return utf8.decode(end < 0 ? text : text.subarray(0, end));
      }
      const one = (at) => {
        if (field.pointer) return this.pointerAt(at);
        switch (field.type) {
          case 'float': return data.getFloat32(at, true);
          case 'double': return data.getFloat64(at, true);
          case 'int': return data.getInt32(at, true);
          case 'short': return data.getInt16(at, true);
          case 'ushort': return data.getUint16(at, true);
          case 'char': case 'int8_t': return data.getInt8(at);
          case 'uchar': case 'uint8_t': case 'bool': return data.getUint8(at);
          case 'uint32_t': return data.getUint32(at, true);
          case 'int64_t': return Number(data.getBigInt64(at, true));
          case 'uint64_t': return Number(data.getBigUint64(at, true));
        }
        const struct = this.structByName.get(field.type);
        return struct && new View(this, struct, at, block);
      };
      return field.array ? Array.from({ length: field.length }, (_, i) => one(offset + i * field.size)) : one(offset);
    }

    view(block, offset = 0, type) {
      const struct = this.struct(type || block.struct);
      return struct && offset + struct.size <= block.length ? new View(this, struct, block.offset + offset, block) : null;
    }

    /**
     * 保存時のアドレスから、ブロックを探す。付属データのアドレスは同じデータブロックの中でしか一意でないので、
     * まず参照元と同じデータブロックの中を探し、無ければ ID 本体を探す。
     */
    find(pointer, from) {
      const owner = from.owner;
      if (owner && !owner.map) {
        owner.map = new Map();
        for (const block of owner.data) if (!owner.map.has(block.pointer)) owner.map.set(block.pointer, block);
      }
      return owner?.map.get(pointer) || this.idByPointer.get(pointer) || null;
    }

    blockBytes(block) { return this.bytes.subarray(block.offset, block.offset + block.length); }

    ids(code) { return this.owners.filter((o) => o.block.code === code).map((o) => this.view(o.block)).filter(Boolean); }

    /** ファイル全体の設定(最後に開いていたシーンなど)。 */
    get global() { const owner = this.owners.find((o) => o.block.code === 'GLOB'); return owner ? this.view(owner.block) : null; }
  }

  const parse = async (buffer) => new BlendFile(await decompress(new Uint8Array(buffer)));

  root.Blend = { parse, BlendError };
})(globalThis);
