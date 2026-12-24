/**
 * Serializes an embedding to pgvector's text form ("[1,2,3]") for use as a
 * bound parameter cast with `$n::vector`. Validates width and finiteness so a
 * bad embedding fails here rather than as an opaque SQL error.
 */
export function toVectorLiteral(values: readonly number[], expectedDim: number): string {
  if (values.length !== expectedDim) {
    throw new RangeError(`Embedding has ${values.length} dimensions; expected ${expectedDim}`);
  }
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new TypeError("Embedding contains a non-finite value");
    }
  }
  return `[${values.join(",")}]`;
}
