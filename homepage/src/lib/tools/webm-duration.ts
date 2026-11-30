/**
 * MediaRecorder writes WebM files as a live stream: the Segment has an unknown
 * size and its Info element has no Duration. Players then show no length and
 * can't seek until they have read the whole file. This adds the Duration (in
 * milliseconds, scaled by the file's TimecodeScale) to the Info element.
 *
 * Only the first few hundred KB are read and rewritten; the clusters after the
 * Info element are reused as they are. Files with a SeekHead before Info (whose
 * offsets would shift) or anything unexpected are returned unchanged.
 */

const EBML_HEADER = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const SEEK_HEAD = 0x114d9b74;
const INFO = 0x1549a966;
const TIMECODE_SCALE = 0x2ad7b1;
const DURATION = 0x4489;
const CLUSTER = 0x1f43b675;

interface Vint {
  value: number;
  length: number;
  /** Size fields only: every value bit set means "unknown size". */
  unknown: boolean;
}

/** Read an EBML variable-length integer. IDs keep their length marker bits. */
const readVint = (bytes: Uint8Array, pos: number, isId: boolean): Vint | null => {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23;
  if (pos + length > bytes.length) return null;
  const mask = 0xff >> length;
  let value = isId ? first : first & mask;
  let allOnes = (first & mask) === mask;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[pos + i];
    if (bytes[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !isId && allOnes };
};

/** An 8-byte EBML size field. */
const encodeSize = (size: number, length = 8): Uint8Array => {
  const out = new Uint8Array(length);
  let rest = size;
  for (let i = length - 1; i > 0; i--) {
    out[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  out[0] = (1 << (8 - length)) | rest;
  return out;
};

const readUint = (bytes: Uint8Array, pos: number, length: number): number => {
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + bytes[pos + i];
  return value;
};

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

export const fixWebmDuration = async (blob: Blob, durationMs: number): Promise<Blob> => {
  if (!(durationMs > 0)) return blob;
  const head = new Uint8Array(await blob.slice(0, 512 * 1024).arrayBuffer());

  const ebmlId = readVint(head, 0, true);
  if (ebmlId?.value !== EBML_HEADER) return blob;
  const ebmlSize = readVint(head, ebmlId.length, false);
  if (!ebmlSize || ebmlSize.unknown) return blob;

  const segmentStart = ebmlId.length + ebmlSize.length + ebmlSize.value;
  const segmentId = readVint(head, segmentStart, true);
  if (segmentId?.value !== SEGMENT) return blob;
  const segmentSize = readVint(head, segmentStart + segmentId.length, false);
  if (!segmentSize) return blob;

  let pos = segmentStart + segmentId.length + segmentSize.length;
  while (pos < head.length) {
    const id = readVint(head, pos, true);
    const size = id && readVint(head, pos + id.length, false);
    if (!id || !size || size.unknown) return blob;
    if (id.value === SEEK_HEAD || id.value === CLUSTER) return blob;
    const dataStart = pos + id.length + size.length;
    const end = dataStart + size.value;
    if (end > head.length) return blob;

    if (id.value === INFO) {
      let timecodeScale = 1_000_000;
      const children: Uint8Array[] = [];
      for (let child = dataStart; child < end; ) {
        const childId = readVint(head, child, true);
        const childSize = childId && readVint(head, child + childId.length, false);
        if (!childId || !childSize || childSize.unknown) return blob;
        const childData = child + childId.length + childSize.length;
        const childEnd = childData + childSize.value;
        if (childEnd > end) return blob;
        if (childId.value === TIMECODE_SCALE) timecodeScale = readUint(head, childData, childSize.value) || timecodeScale;
        if (childId.value !== DURATION) children.push(head.subarray(child, childEnd));
        child = childEnd;
      }

      const duration = new Uint8Array(11);
      duration.set([0x44, 0x89, 0x88]);
      new DataView(duration.buffer).setFloat64(3, (durationMs * 1_000_000) / timecodeScale);
      const body = concat([...children, duration]);
      const info = concat([head.subarray(pos, pos + id.length), encodeSize(body.length), body]);

      let before: Uint8Array = head.subarray(0, pos);
      if (!segmentSize.unknown) {
        // A sized Segment grows by the same amount; rewrite its size in place.
        const grown = segmentSize.value + info.length - (end - pos);
        if (grown >= 2 ** (7 * segmentSize.length) - 1) return blob;
        before = concat([
          head.subarray(0, segmentStart + segmentId.length),
          encodeSize(grown, segmentSize.length),
          head.subarray(segmentStart + segmentId.length + segmentSize.length, pos),
        ]);
      }
      return new Blob([before as BlobPart, info as BlobPart, blob.slice(end)], { type: blob.type });
    }
    pos = end;
  }
  return blob;
};
