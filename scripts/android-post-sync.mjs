import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.join(
  process.cwd(),
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
);

if (!fs.existsSync(manifestPath)) {
  console.log('AndroidManifest.xml not found yet; run "npx cap add android" first.');
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, 'utf8');
let changed = false;

const additions = [
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
];

const missing = additions.filter((line) => !xml.includes(line));
if (missing.length > 0 && xml.includes('<application')) {
  const injection = `    ${missing.join('\n    ')}\n\n`;
  xml = xml.replace('<application', `${injection}    <application`);
  fs.writeFileSync(manifestPath, xml, 'utf8');
  changed = true;
}

console.log(
  changed
    ? 'Updated AndroidManifest.xml with camera permission for QR/barcode scanning.'
    : 'AndroidManifest.xml already contains camera permissions.',
);
