const https = require('https');
const fs = require('fs');
const path = require('path');

const fonts = [
  { name: 'PlusJakartaSans-Regular.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/plus-jakarta-sans@latest/latin-400-normal.ttf' },
  { name: 'PlusJakartaSans-Medium.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/plus-jakarta-sans@latest/latin-500-normal.ttf' },
  { name: 'PlusJakartaSans-SemiBold.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/plus-jakarta-sans@latest/latin-600-normal.ttf' },
  { name: 'PlusJakartaSans-Bold.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/plus-jakarta-sans@latest/latin-700-normal.ttf' },
  { name: 'PlusJakartaSans-ExtraBold.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/plus-jakarta-sans@latest/latin-800-normal.ttf' },
];

const targetDirs = [
  path.join(__dirname, '..', 'mobile-app', 'assets', 'fonts'),
  path.join(__dirname, '..', 'rider-app', 'assets', 'fonts')
];

targetDirs.forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Failed to download ${url}: status code ${res.statusCode}`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => file.close(resolve));
      file.on('error', err => {
        fs.unlink(dest, () => reject(err));
      });
    }).on('error', reject);
  });
}

(async () => {
  for (const f of fonts) {
    const tempFile = path.join(__dirname, f.name);
    console.log(`Downloading ${f.name}...`);
    await download(f.url, tempFile);
    const stat = fs.statSync(tempFile);
    console.log(`  Downloaded ${f.name} (${stat.size} bytes)`);

    for (const dir of targetDirs) {
      const dest = path.join(dir, f.name);
      fs.copyFileSync(tempFile, dest);
      console.log(`  Copied to ${dest}`);
    }
    fs.unlinkSync(tempFile);
  }
  // Cleanup test-font.ttf if present
  const testFont = path.join(__dirname, '..', 'mobile-app', 'test-font.ttf');
  if (fs.existsSync(testFont)) fs.unlinkSync(testFont);
  console.log('All fonts successfully downloaded and bundled in both apps!');
})();
