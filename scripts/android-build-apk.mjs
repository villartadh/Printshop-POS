import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const androidDir = path.join(process.cwd(), 'android');
if (!fs.existsSync(androidDir)) {
  console.error('Missing android/ directory. Run "npm i @capacitor/core @capacitor/cli @capacitor/android" and "npx cap add android" first.');
  process.exit(1);
}

const isRelease = process.argv.includes('--release');
const gradleTask = isRelease ? 'assembleRelease' : 'assembleDebug';
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

const result = spawnSync(gradlew, [gradleTask], {
  cwd: androidDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const apkRelative = isRelease
  ? path.join('android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk')
  : path.join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

console.log(`Android APK build finished: ${apkRelative}`);
