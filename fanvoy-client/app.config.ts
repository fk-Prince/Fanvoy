import type { ExpoConfig } from 'expo/config';

import APP from './src/config/app.json';

const PLUM = '#2E0719';

type Env = Record<string, string | undefined>;

/**
 * Which kind of build this is: the profile in eas.json, which Expo names while it builds. Null on a developer's computer,
 * where the demo and plain http are fine. A build at Expo with a profile that is not known here counts as one for the stores.
 */
export function stageOf(env: Env): 'development' | 'preview' | 'production' | null {
  const stage = env.EAS_BUILD_PROFILE?.trim() || (env.EAS_BUILD === 'true' ? 'production' : '');
  if (!stage) return null;
  return stage === 'development' || stage === 'preview' ? stage : 'production';
}

/** Names that only work on one computer or stand for an example. An address of numbers can't have a normal certificate. */
const NOT_REAL = /(^|\.)(example(\.(com|org|net))?|localhost|local|test|invalid)$|^[\d.]+$|^\[/i;

function hostOf(value: string): string {
  // Map addresses hold {z}/{x}/{y}, and `mailto:` has no host of its own.
  const [, mail, host] = /^(?:mailto:[^@\s]+@([^?\s]+)|[a-z]+:\/\/([^/?#:\s]+|\[[^\]]*\]).*)$/i.exec(value) ?? [];
  return mail ?? host ?? '';
}

/** What must be fixed before this build is worth making. In a preview the demo and example pages are still allowed. */
export function buildProblems(env: Env): string[] {
  const stage = stageOf(env);
  if (stage !== 'preview' && stage !== 'production') return [];
  const isStore = stage === 'production';
  const problems: string[] = [];
  const check = (name: string, starts: RegExp, wanted: string, isNeeded: boolean) => {
    const value = env[name]?.trim();
    if (!value) {
      if (isNeeded) problems.push(`${name} is missing.`);
    } else if (!starts.test(value) || !hostOf(value)) problems.push(`${name} must be ${wanted}.`);
    else if (isStore && NOT_REAL.test(hostOf(value))) problems.push(`${name} is still an example or an address inside one network.`);
  };
  const isDemo = !env.EXPO_PUBLIC_API_URL?.trim();
  if (isStore && isDemo) problems.push('EXPO_PUBLIC_API_URL is missing, so this would be the demo with made-up concerts and people.');
  check('EXPO_PUBLIC_API_URL', /^https:\/\//i, 'an https:// address', false);
  check('EXPO_PUBLIC_LIVE_URL', /^wss:\/\//i, 'a wss:// address', isStore);
  if (isStore && !env.EXPO_PUBLIC_LIVE_KEY?.trim()) problems.push('EXPO_PUBLIC_LIVE_KEY is missing.');
  check('EXPO_PUBLIC_TERMS_URL', /^https:\/\//i, 'an https:// address', true);
  check('EXPO_PUBLIC_PRIVACY_URL', /^https:\/\//i, 'an https:// address', true);
  check('EXPO_PUBLIC_SUPPORT_URL', /^(https:\/\/|mailto:)/i, 'an https:// address or mailto: with an email address', true);
  for (const name of ['EXPO_PUBLIC_MAP_TILES_URL', 'EXPO_PUBLIC_MAP_SEARCH_URL', 'EXPO_PUBLIC_MAP_CREDIT_URL']) {
    check(name, /^https:\/\//i, 'an https:// address', true);
  }
  const client = env.EXPO_PUBLIC_MAP_CLIENT?.trim();
  if (!client) problems.push('EXPO_PUBLIC_MAP_CLIENT is missing.');
  else if (isStore && /ConcertTripDemo/i.test(client)) problems.push('EXPO_PUBLIC_MAP_CLIENT is still the test name.');
  return problems;
}

const problems = buildProblems(process.env);
if (problems.length) {
  throw new Error([
    `This ${stageOf(process.env)} build was stopped, because its settings are not ready:`,
    ...problems.map((problem) => `  - ${problem}`),
    'Set them on expo.dev under "Environment variables" as plain text, for the environment that eas.json names.',
  ].join('\n'));
}

const stage = stageOf(process.env);
const isRelease = stage === 'preview' || stage === 'production';

const config: ExpoConfig = {
  name: APP.name,
  slug: APP.slug,
  scheme: APP.scheme,
  version: APP.version,
  orientation: 'portrait',
  icon: './fanvoy-logo/icons/ios/icon-1024.png',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: APP.identifier,
    supportsTablet: true,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
    // Apple does not read all manifests inside libraries, so their reasons are repeated here. When one is added or
    // updated, compare with the PrivacyInfo.xcprivacy files in node_modules.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1', '0A2A.1', '3B52.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1', '85F4.1'] },
      ],
    },
  },
  android: {
    package: APP.identifier,
    adaptiveIcon: {
      foregroundImage: './fanvoy-logo/icons/android/adaptive-foreground-1024.png',
      backgroundImage: './fanvoy-logo/icons/android/adaptive-background-1024.png',
      monochromeImage: './fanvoy-logo/icons/android/adaptive-monochrome-1024.png',
      backgroundColor: '#FF5C9E',
    },
    predictiveBackGestureEnabled: true,
    // Birth date and chats stay on this phone: no copy in the owner's cloud backup outlives a deleted account.
    allowBackup: false,
    // Beyond the network, the app only uses notifications, and asks for those on their settings page.
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      // Drawing over other apps is only for the error window of development builds.
      ...(isRelease ? ['android.permission.SYSTEM_ALERT_WINDOW'] : []),
    ],
    // Notifications on Android need this file from Firebase. It is a secret file on expo.dev, never in the repository.
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
  },
  web: { output: 'single', favicon: './fanvoy-logo/icons/web/icon-48.png' },
  plugins: [
    'expo-router',
    ['expo-secure-store', { faceIDPermission: false }],
    'expo-system-ui',
    'expo-localization',
    ['expo-notifications', { icon: './fanvoy-logo/symbol/fanvoy-symbol-white.png', color: '#FF5C9E', defaultChannel: 'default' }],
    [
      'expo-image-picker',
      {
        photosPermission: 'Fanvoy uses the photos and videos you choose, for your profile picture and your group chats.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    [
      'expo-splash-screen',
      { image: './fanvoy-logo/symbol/fanvoy-symbol-pink.png', imageWidth: 160, backgroundColor: PLUM },
    ],
  ],
  extra: APP.easProjectId ? { eas: { projectId: APP.easProjectId } } : undefined,
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
