const Jimp = require('jimp');

async function main() {
  console.log('Reading icon...');
  const image = await Jimp.read('apps/mobile/assets/icon.png');
  
  // Adaptive icons should have a foreground that is padded.
  // A 1024x1024 image should have the logo strictly within the inner ~66% (radius).
  // So logo size ~ 600x600.
  const bg = new Jimp(1024, 1024, 0x00000000); // Transparent background
  image.resize(600, 600, Jimp.RESIZE_BICUBIC);
  
  // Center the image
  bg.composite(image, 212, 212); // (1024 - 600) / 2 = 212
  
  console.log('Writing adaptive-icon.png...');
  await bg.writeAsync('apps/mobile/assets/adaptive-icon.png');
  console.log('Done.');
}
main().catch(console.error);
