// jpeg-lossless-decoder-js 2.x declares `types` in its package.json but does
// not ship the file. This covers the part src/utils/dicom.ts uses.
declare module "jpeg-lossless-decoder-js" {
	export class Decoder {
		constructor(buffer?: ArrayBuffer | null, numBytes?: number);
		/**
		 * Decode one JPEG Lossless (ITU T.81 process 14) bitstream. Returns the
		 * stored sample values in platform byte order: Uint8Array for precision
		 * <= 8, Uint16Array otherwise. Colour samples come out interleaved (RGBRGB…).
		 */
		decode(
			buffer?: ArrayBuffer,
			offset?: number,
			length?: number,
			numBytes?: number
		): Uint8Array | Uint16Array;
		frame: { dimX: number; dimY: number; numComp: number; precision: number };
	}
}
