const sharp = require('sharp');
const pngToIco = require('png-to-ico').default;
const fs = require('fs');

async function run() {
    console.log('Starting icon generation...');
    const input = 'assets/mail-logo_V5.png';
    const metadata = await sharp(input).metadata();
    const size = Math.max(metadata.width, metadata.height);

    console.log(`Original size: ${metadata.width}x${metadata.height}. Padding to ${size}x${size}...`);
    const squareBuffer = await sharp(input)
        .resize(size, size, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toBuffer();

    console.log('Saving build/icon.png (1024x1024)...');
    await sharp(squareBuffer).resize(1024, 1024).toFile('build/icon.png');
    
    console.log('Saving assets/icon.png (256x256)...');
    await sharp(squareBuffer).resize(256, 256).toFile('assets/icon.png');

    console.log('Generating ico files...');
    const icoBuffer = await pngToIco('assets/icon.png');
    fs.writeFileSync('build/icon.ico', icoBuffer);
    fs.writeFileSync('assets/icon.ico', icoBuffer);
    
    console.log('Icon generation complete!');
}

run().catch(console.error);
