const sharp = require('sharp');
const pngToIco = require('png-to-ico').default;
const fs = require('fs');

async function run() {
    console.log('Starting icon generation...');
    const input = 'assets/Gmail_icon_(2020).svg';
    
    console.log(`Rendering SVG to 1024x1024 square with padding...`);
    // density 2400 ensures the SVG is rendered crisply before resizing
    const squareBuffer = await sharp(input, { density: 2400 })
        .resize(1024, 1024, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toBuffer();

    console.log('Saving build/icon.png (1024x1024)...');
    await sharp(squareBuffer).toFile('build/icon.png');
    
    console.log('Saving assets/icon.png (256x256)...');
    await sharp(squareBuffer).resize(256, 256).toFile('assets/icon.png');

    console.log('Generating ico files...');
    const icoBuffer = await pngToIco('assets/icon.png');
    fs.writeFileSync('build/icon.ico', icoBuffer);
    fs.writeFileSync('assets/icon.ico', icoBuffer);
    
    console.log('Icon generation complete!');
}

run().catch(console.error);
