Real encoder output for `src/image` tests: Chromium's canvas `toBlob` at quality 0.85 for a 256 × 256
drawing (opaque, and with transparency). Each embeds an sRGB ICC profile, which `inspectRaster`
refuses and `stripMetadata` removes. No photo of a person.
