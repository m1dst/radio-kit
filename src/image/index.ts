/**
 * `@sdarc/radio-kit/image`: checks that a PNG, JPEG or WebP file is a single still picture with no
 * hidden details (EXIF, XMP, text, comments, colour profiles), and removes such details. Pure: Node,
 * Workers and browsers (Worked All 027).
 */
export { inspectRaster, stripMetadata, RASTER_TYPES, type RasterType, type RasterCheck } from './inspect.js';
