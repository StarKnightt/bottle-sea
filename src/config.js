// URL options and quality tiers.
//   ?hud=0      no interface at all (recordings, checks)
//   ?q=low|high|film   force a quality tier
//   ?t=12.5     open frozen on that film time
//   ?cam=waves  with ?hud=0, hold on a named still (see film/shots.js)
const params = new URLSearchParams(location.search);

const isPhone = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);

const TIERS = {
  low: {
    fftSize: 128, oceanRings: 220, oceanSegments: 224, voxel: 2.1, shadowSize: 2048,
    cloudSize: [1024, 384], cloudSteps: 30, reflectionScale: 0, bushes: 0.4, spray: 0.45,
    maxPixels: 1280 * 720, maxDpr: 1.5, msaa: 4,
  },
  high: {
    fftSize: 256, oceanRings: 400, oceanSegments: 448, voxel: 1.25, shadowSize: 4096,
    cloudSize: [2048, 640], cloudSteps: 44, reflectionScale: 0.5, bushes: 1, spray: 1,
    maxPixels: 1920 * 1080, maxDpr: 2, msaa: 4,
  },
  // The film is drawn frame by frame, so it can afford what real time cannot.
  film: {
    fftSize: 512, oceanRings: 640, oceanSegments: 720, voxel: 0.95, shadowSize: 8192,
    cloudSize: [4096, 1280], cloudSteps: 72, reflectionScale: 1, bushes: 1.25, spray: 1.8,
    maxPixels: 3840 * 2160, maxDpr: 1, msaa: 4,
  },
};

const tierName = TIERS[params.get('q')] ? params.get('q') : (isPhone ? 'low' : 'high');

export const config = {
  params,
  isPhone,
  tier: tierName,
  ...TIERS[tierName],
  hud: params.get('hud') !== '0',
  startTime: params.has('t') ? Number(params.get('t')) : null,
  cam: params.get('cam'),
};

export { FILM_LENGTH } from './film/script.js';
