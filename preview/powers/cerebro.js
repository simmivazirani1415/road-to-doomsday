// Road to Doomsday v5 · power for X-Men (2000): the Cerebro helmet. "Find mutants".
//
// Idle: a cold blue glow wakes in the helmet and thin telepathic filaments drift out toward the visitor's hand / pointer.
// Hold an open palm still for 1 s (or push, press and hold, or the "Find mutants" button) and the world is engulfed by
// Cerebro's chamber: a deep blue-black sphere of curved panels floods out from the helmet behind concentric telepathic
// rings, and thousands of minds ignite as the wavefront passes them: an Earth made of people (white), with mutants (red),
// drawn as WebGL points with real perspective. The far hemisphere renders UNDER the helmet and the near hemisphere OVER
// it, so the helmet sits inside the globe. Move your hand (or drag) to turn the globe under the search beam; the X-Men
// stations on the rail lock on one by one, each tethered to its mutant on the globe. After ~7.5 s (or a clench) the minds
// are drawn back into the helmet, the rings collapse and the chamber closes.
//
// Layers: under (WebGL2: chamber, rings, far minds) · over (WebGL2: helmet bloom, near minds) · over (2D: filaments,
// charge ring, station locks, tethers, labels). No per-frame allocations in the hot paths.

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const eOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const eIn = (t) => Math.pow(clamp(t, 0, 1), 2.2);

const XIDS = ['xm', 'dofp', 'lo', 'dw'];
const XNAME = { xm: 'X-Men', dofp: 'Days of Future Past', lo: 'Logan', dw: 'Deadpool & Wolverine' };
const XGEO = { xm: [-73.7, 41.1], dofp: [-77.0, 38.9], lo: [-106.4, 31.8], dw: [-101.0, 48.8] }; // each film's mutant signal
const YAW0 = 40 * DEG, PITCH0 = 12 * DEG;   // open on the Atlantic: the Americas upper-left, Europe / Africa right
const CAM_D = 3.2;                          // camera distance from the globe centre (globe radius = 1)

/* ------------------------------------------------------------------------------------------------ */
/* Earth, coarse: land polygons (lon lat pairs), "!" = water cut out; population hubs                */
/* ------------------------------------------------------------------------------------------------ */
const LAND = [
  '-168 66 -162 70 -156 71.3 -141 69.6 -128 70 -115 68.5 -95 72 -82 73 -80 68 -88 64 -94 59 -92 57 -82 55 -79 52 -77 60 -78 62.5 -70 61 -64 60 -61 56 -56 52 -60 47 -66 45 -70 43 -70.5 41.8 -74 40.5 -76 37 -75.5 35.2 -81 31.5 -80 27 -80.5 25.2 -82.5 27.5 -84 30 -89 30.2 -94 29.5 -97.5 26 -97.5 22 -95 18.6 -91 19 -90.5 21 -87 21.5 -88 16 -83.5 15 -83.5 11 -79.5 9.3 -77.5 8.5 -80 7.5 -83 8.5 -86 11 -88 13.3 -92 14.5 -96 15.7 -101 17.2 -105.5 20 -105.5 23 -109 25.5 -112.5 29.5 -114.5 31.5 -117 32.5 -120.5 34.5 -123.8 39.5 -124.5 42.5 -124 46.5 -123 48.5 -127 50.5 -130 54.5 -134 58 -140 59.8 -146 61 -152 59.5 -156 57.5 -162 55 -158 58.5 -162 60 -166 62 -165 64.5',
  '-73 78 -60 82 -30 83.5 -20 81.5 -18 76 -22 70 -32 68 -40 65 -43 60 -49 61.5 -53 66 -55 71 -60 76',
  '-90 73 -80 73.5 -72 72 -65 68 -63 66 -66 63 -73 63 -78 65 -85 69',
  '-80 9 -75 11 -71.5 12.4 -64 10.7 -60 8.5 -52 5 -50 0 -44 -2.5 -35 -5.5 -35 -9 -39 -15 -39.5 -19 -41 -22 -44.5 -23.2 -48.5 -26 -48.6 -28.5 -53 -34 -57.5 -35 -56.8 -36.5 -62 -39 -62.5 -41 -65 -42.5 -65.5 -45 -67.5 -46.5 -66 -48 -69 -51 -68.5 -52.5 -71 -54 -74.5 -52 -75.5 -48 -74 -44 -73.5 -38 -71.5 -31 -71.3 -25 -70.3 -18.5 -75.5 -15 -78 -11 -81 -6 -80.5 -2 -80 1 -78.5 2.5 -77.5 4 -77.3 7',
  '-9.5 43 -9 39 -9 37 -6 36 -2 36.7 0 38.8 0.5 40.5 3.2 42 3 43.3 6 43 8.5 44.3 10.5 43.5 12.5 41.5 16 38 15.8 40 18.5 40.2 16 41.8 13.5 43.6 12.3 45.3 13.7 45.6 15.5 44 19.5 41.8 19.4 40.3 21 38 23 36.5 24 38 22.8 40.5 26 40.8 29 41 26.5 40 26.2 39 27.3 37 30.5 36.3 36 36.5 35.8 34.5 34.5 31.5 34.9 29.5 35.5 28 39 21.5 42.7 16 43.5 12.7 45 12.8 51 15 55 17.5 57 18.8 59.8 22.5 56.4 26.3 51.5 24.2 50.8 25.8 48 29.6 50.5 30.2 54.3 26.8 57.3 25.8 61.6 25.2 66.5 25.4 68.5 23.5 70.5 20.8 72.8 19 74.5 14.5 76.5 8.6 77.5 8 80.2 13 80.3 15.8 82.3 17 87 21.3 89 22 91.8 22.3 94.3 18.3 94.5 16 97.5 16.6 98.5 13.2 98.3 8.3 100.4 3.8 103.5 1.3 104.2 1.5 103.4 4.5 102.2 6.2 100.4 7.2 99.7 11.2 100.1 13.4 102.5 12.2 105 8.6 106.8 10.4 109.3 11.8 108.8 15.5 106.6 17.6 105.6 19 107.6 21.5 110.5 21.2 113.5 22.2 117 23.6 119.5 26 121.8 30.8 120.5 32.5 119.2 35 122.5 36.9 118.9 37.5 117.9 38.5 121.6 40.9 122.3 40.4 121.2 39 124.3 39.9 126.6 37.8 126.5 34.5 129.4 35.6 129.5 37.2 127.5 39.8 129.7 41 130.9 42.6 135.5 43.8 140.3 48.5 140.5 52 135.2 54.8 138.2 56.5 142.2 59 149 59.6 154.5 59.3 156.7 61.5 160.1 61.6 162.9 61.6 156.4 57.9 156.6 51 158.9 52.9 162.1 56.2 163.3 57.8 166.3 59.8 170.3 60 174.6 61.8 178 64.5 180 65 180 69 176 69.9 170.5 70.1 161 69.6 159 70.9 152 70.8 143.5 72.8 139.8 71.5 131.3 70.8 128.9 72.5 122 73 113.5 73.6 110 74 112.8 75.8 107.3 77 104.3 77.7 99.4 76.3 94 76 88 75.1 84.2 73.8 80.5 73.6 80.8 72.1 75 72.8 72.8 72.2 72.5 69 70 73 68.5 71 66.5 69.5 60 68.8 53.7 68.9 46.3 68.2 44 66.5 41.5 67.7 36 69.1 33 69.5 28.2 71.2 24 71 17.7 69.5 15 68.6 12.4 65.9 10.6 64 5.1 62 5 61 5.7 58.6 7 58 8.4 58.3 10.4 59.5 11 58.8 12.3 56.1 12.8 55.4 14.3 55.5 16 56.2 16.5 57 18.5 59 19 60 17.2 61.3 17.9 62.7 21.5 64.4 22 65.8 25.4 65.1 21.5 62.7 21.5 60.7 22.9 59.8 26 60.4 29.1 59.97 23.4 59.2 23.5 58.3 21.3 57.4 21 55 18.6 54.7 14.4 53.9 12.6 54.4 10.9 54 10.4 55.6 10.1 57.6 8.3 56.8 8.5 55.2 8.7 53.9 7 53.5 5 53 4 51.6 2.5 51.1 1.6 50.2 -1 49.4 -1.6 48.6 -4.6 48.7 -4.5 47.9 -2.3 47 -1.2 46 -1.5 43.5 -4 43.4 -8 43.7',
  '!28 41.5 28.5 43.8 30.5 46.3 32.5 45.8 33.5 44.5 36.5 45.2 38.5 44.5 41.5 41.7 39 41 35 42 32 41.5 29.2 41.2',
  '!46.8 44.5 47.5 45.8 49.3 46.5 51.5 47 53 46.6 53.2 45 51.4 44.5 51 43.3 52.8 41.5 52.9 40.3 54 38.5 53.9 37.2 51 36.8 49 37.6 49.5 40.3 48.6 41.8 47.5 43',
  '-17 21 -16.5 19.5 -16.3 16 -17.5 14.7 -16.7 12.3 -15 11 -13 9 -11.5 6.9 -7.5 4.4 -4 5.2 1 5.9 4.5 6.3 6 4.3 8.5 4.5 9.5 3.6 9.8 2 9.2 -1 11.5 -4.5 12.3 -6 13.4 -8.4 12.3 -13.8 11.8 -17 14.4 -22.5 15.2 -27.1 16.5 -28.6 18.2 -31.7 18.3 -34.1 20 -34.8 22.5 -34 25.8 -33.7 28.2 -32.7 31.3 -29.4 32.6 -26.4 32.9 -25.9 35.5 -24.1 35.4 -21.8 34.7 -20.5 36.8 -17.9 40.5 -15 40.5 -10.8 39.3 -7.5 39.2 -4.7 41 -1.7 43.8 2.3 47.7 5.9 51.2 10.6 51.1 12 48.9 11.4 44.1 10.4 43.3 11.9 41.9 14.3 39.8 15.5 38.4 18 37.2 21 35.5 23.8 34 26.6 32.3 29.8 32.4 31.3 29.7 31.2 25.2 31.6 22.9 32.6 20.1 32.2 19.1 30.3 15.7 31.4 11.1 33.3 10.3 36.7 9.5 37.4 3.2 36.8 -1.9 35.1 -5.9 35.8 -6.8 34 -9.8 30.6 -11.7 28.1 -14.5 26.2',
  '49.3 -12 50.4 -15.5 49.8 -17 48.5 -20.5 47.1 -24.9 45.2 -25.6 43.6 -23.6 43.3 -21.8 44.4 -19.5 44 -17 46.3 -15.8 48 -14',
  '113.4 -22.5 113.8 -26.5 115 -29.5 115.6 -33.5 115 -34.3 118 -35 121.8 -33.8 124 -33.4 126 -32.3 129 -31.6 131.2 -31.5 134.3 -32.8 135.8 -34.8 137.7 -35.1 138.1 -34.2 138.4 -35.6 140.7 -38 143.6 -38.8 146.3 -39.1 148 -37.9 150 -37.4 150.7 -35.2 153.1 -31 153.6 -28 153.1 -25.5 150.8 -22.6 149.3 -21 146.4 -18.9 145.3 -15 143.5 -13.8 142.5 -10.7 141.5 -13.6 141.6 -16.4 140.5 -17.6 139.1 -17 135.9 -15.2 136.8 -12.2 132.6 -11.5 130.1 -12.9 129.3 -14.9 126.1 -14.2 124.4 -16.3 122.2 -18.2 121 -19.5 117.4 -20.7 114.6 -21.8',
  '-5.7 50 -3 50.6 1.4 51.2 1.7 52.7 0.2 53.5 -0.4 54.5 -1.6 55.6 -2.4 56.4 -1.8 57.6 -3.1 58.6 -5 58.6 -6.2 56.8 -5.6 55.3 -4.8 54.8 -3 54 -3 53.2 -4.6 52.8 -5.3 51.7 -3.2 51.4',
  '-6 52.1 -6 53.8 -6.4 55.2 -8.5 55.2 -10 54.2 -9.8 53.4 -10.4 52 -9.5 51.6',
  '130 31.4 131.4 31.4 132 33.2 134.7 33.8 135.6 33.5 136.9 34.3 139 34.8 140.9 35.7 140.6 38 141.5 38.4 142 39.6 141.4 41.4 141.2 42.6 143.4 42 145.5 43.3 144.8 44.1 141.9 45.5 141.4 43.4 140 42.3 140.1 41.2 139.9 39.5 139.4 38.1 137.2 36.8 135.9 35.6 133 35.5 130.9 34.3 130 33.4',
  '95.3 5.6 97.5 5.2 100.4 2.2 103.8 -1 106 -3 105.8 -5.8 104.6 -5.9 102.3 -4 100.9 -2 98.6 1.8',
  '109 1.5 109.6 -1.3 110.2 -2.9 114.5 -3.7 116.1 -3.9 116.5 -1.6 117.9 0.9 119 5.3 117 6.9 115.5 5.3 113 3.2 111 1.6',
  '105.2 -6.8 108.6 -7.8 114.6 -8.8 114.4 -7.7 110.5 -6.9 106 -5.9',
  '131 -1.3 134.2 -0.9 138 -1.6 141 -2.6 145 -4.4 147.6 -6.1 150.8 -10.3 147.5 -10.1 146 -8 143.3 -9 141 -9.1 137.9 -8.4 137.6 -5.6 135 -4.5 133 -4 132 -2.8',
  '120.6 18.5 122.2 18.5 122.5 16.2 121.6 15.9 124 13.2 125.5 12.5 126.5 7.3 125.4 5.6 122 7 123.5 8.6 124.6 10 122.9 11.2 121.8 12.4 120.6 14.3',
  '172.7 -34.5 174.5 -36.5 178.5 -37.7 177 -39.3 175.2 -41.6 174 -41.3 172.8 -40.5 171.2 -44.4 169 -46.6 166.5 -46 168.3 -44 171.5 -41.8 173 -40.8 174.6 -39.9 173.9 -38.9 174.6 -37.3',
  '79.9 9.8 81.8 7.5 81.2 6.2 80.1 6', '120.1 23 121 25.2 122 25 121.2 22.3',
  '-24 65.5 -22 66.4 -16 66.5 -13.6 65.1 -18.5 63.4 -22.5 63.8',
  '-85 21.8 -81.7 23.1 -77.1 21.6 -74.1 20.2 -77.8 19.9 -80.3 21.7', '-74.4 18.5 -72.8 19.9 -69.9 19.6 -68.3 18.6 -71.4 17.6',
];
// lon lat weight radius(deg): cities, then broad population regions
const HUBS = '-74 40.7 1 3 -118.2 34 .8 2.5 -87.6 41.9 .6 2.5 -99.1 19.4 1 3 -46.6 -23.5 1 3 -43.2 -22.9 .6 2 -58.4 -34.6 .7 2.5 -77 -12 .5 2 -74 4.7 .5 2.5 -0.1 51.5 .8 2.5 2.35 48.86 .8 2.5 13.4 52.5 .5 2.5 -3.7 40.4 .5 2.5 12.5 41.9 .5 2.5 37.6 55.75 .8 3 29 41 .8 2.5 31.2 30 .9 2.5 3.4 6.5 .9 3 15.3 -4.3 .6 2.5 36.8 -1.3 .5 2.5 28 -26.2 .6 2.5 51.4 35.7 .6 2.5 67 24.9 .8 2.5 77.2 28.6 1.2 3 72.9 19 1.1 2.5 88.4 22.6 1 2.5 90.4 23.8 1 2.5 77.6 13 .7 2.5 100.5 13.75 .7 2.5 106.8 -6.2 1 2.5 121 14.6 .8 2 121.5 31.2 1.2 3 116.4 39.9 1 3 113.3 23.1 1.1 3 104 30.7 .7 3 127 37.5 .8 2 139.7 35.7 1.2 2 135.5 34.7 .6 1.5 151.2 -33.9 .5 1.5 145 -37.8 .4 1.5 -79.4 43.7 .5 2 -84.4 33.7 .4 2 -95.4 29.8 .4 2 -122.4 37.8 .5 2 -80.2 25.8 .4 1.5 -122.3 47.6 .3 1.5 -70.7 -33.4 .4 2 38.7 9 .4 2.5 46.7 24.7 .4 2 74.3 31.5 .6 2.5 106.7 10.8 .6 2 105.8 21 .5 2 103.8 1.35 .4 1.5 55.3 25.2 .3 1.5 30.5 50.45 .3 2 21 52.2 .3 2 ' +
  '114 31 .45 9 80 25 .5 8 78 15 .35 6 10 49 .3 10 -82 38 .28 8 6 9 .3 6 110 -7 .35 4 39 9 .2 5 -44 -18 .2 7 -100 21 .25 6 137 36 .35 4 104 15 .25 7 31 27 .3 3';

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const unit = (lon, lat, o, i) => { const a = lon * DEG, b = lat * DEG; o[i] = Math.cos(b) * Math.sin(a); o[i + 1] = Math.sin(b); o[i + 2] = Math.cos(b) * Math.cos(a); };

// the minds: [globe points][4 film mutants][deep-field points]; seed = [size, type 0 human/1 mutant/2 film/3 field, phase, delay|index]
function buildMinds(nG, nF) {
  const MW = 720, MH = 360, cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, MW, MH);
  for (const s of LAND) {
    const cut = s[0] === '!', v = (cut ? s.slice(1) : s).trim().split(/\s+/).map(Number);
    g.globalCompositeOperation = cut ? 'destination-out' : 'source-over'; g.fillStyle = '#f00'; g.beginPath();
    for (let i = 0; i < v.length; i += 2) { const x = (v[i] + 180) * 2, y = (90 - v[i + 1]) * 2; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.closePath(); g.fill();
  }
  g.globalCompositeOperation = 'lighter';
  const h = HUBS.trim().split(/\s+/).map(Number);
  for (let i = 0; i < h.length; i += 4) {
    const lon = h[i], lat = h[i + 1], w = h[i + 2], r = h[i + 3] * 2;
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, `rgba(0,${Math.round(255 * Math.min(1, w))},0,1)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.setTransform(1 / Math.max(0.35, Math.cos(lat * DEG)), 0, 0, 1, (lon + 180) * 2, (90 - lat) * 2); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  let D = null; try { D = g.getImageData(0, 0, MW, MH).data; } catch { D = null; }
  const N = nG + 4 + nF, pos = new Float32Array(N * 3), seed = new Float32Array(N * 4), R = rng(0xC3EB);
  let k = 0, guard = 0;
  while (k < nG && guard++ < 600000) {
    const z = R() * 2 - 1, lon = R() * 360 - 180, lat = Math.asin(z) / DEG;
    if (D) {
      const i = ((Math.min(MH - 1, (90 - lat) * 2 | 0) * MW) + Math.min(MW - 1, (lon + 180) * 2 | 0)) * 4;
      if (D[i] < 128) continue;
      if (R() > 0.1 + 0.9 * Math.min(1, D[i + 1] / 255 * 1.15)) continue;
    }
    unit(lon, lat, pos, k * 3);
    seed[k * 4] = R(); seed[k * 4 + 1] = R() < 0.03 ? 1 : 0; seed[k * 4 + 2] = R(); seed[k * 4 + 3] = R(); k++;
  }
  const nGlobe = k;
  XIDS.forEach((id, j) => { unit(XGEO[id][0], XGEO[id][1], pos, k * 3); seed[k * 4] = 1; seed[k * 4 + 1] = 2; seed[k * 4 + 2] = R(); seed[k * 4 + 3] = j; k++; });
  // deep field: minds floating in the chamber between the camera and the far wall
  for (let j = 0; j < nF; j++) {
    let x, y, z, n = 0;
    do { const d = 0.9 + Math.pow(R(), 0.75) * 6.5; x = (R() - 0.5) * 1.5 * d; y = (R() - 0.5) * 1.1 * d; z = CAM_D - d; n++; } while (x * x + y * y + z * z < 1.35 && n < 20);
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    seed[k * 4] = R(); seed[k * 4 + 1] = 3; seed[k * 4 + 2] = R(); seed[k * 4 + 3] = R(); k++;
  }
  return { pos, seed, count: k, nGlobe };
}

/* ------------------------------------------------------------------------------------------------ */
/* Shaders                                                                                          */
/* ------------------------------------------------------------------------------------------------ */
const VS_QUAD = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const FS_BG = `#version 300 es
precision highp float;
uniform vec2 u_res; uniform float u_dpr; uniform vec4 u_h; uniform float u_cover; uniform vec4 u_ring[6];
uniform vec4 u_globe; uniform vec3 u_rail; uniform float u_t; uniform float u_mode; uniform vec4 u_beam;
out vec4 o;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, u_res.y * u_dpr - gl_FragCoord.y) / u_dpr;
  vec2 d = p - u_h.xy; float r = length(d) + 1e-3; float diag = length(u_res);
  vec3 ringC = vec3(0.0); float ringL = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 R = u_ring[i]; if (R.y <= 0.001) continue;
    float dr = r - R.x, w = R.z;
    float core = exp(-dr * dr / (w * w)), glow = exp(-dr * dr / (w * w * 110.0));
    float wake = dr * R.w < 0.0 ? exp(-abs(dr) / (w * 16.0)) : 0.0;
    ringC += R.y * (vec3(0.80, 0.92, 1.0) * core + vec3(0.16, 0.38, 1.0) * (glow * 0.30 + wake * 0.14));
    ringL += R.y * (core * 0.6 + glow * 0.5 + wake * 0.35);
  }
  if (u_mode > 0.5) {                                   // over the helmet: cold bloom + faint ring glints + the beam spot
    float hs = u_h.z;
    vec3 c = vec3(0.16, 0.40, 1.0) * exp(-pow(r / (hs * 1.1), 2.0)) * (0.07 + 0.20 * u_h.w);
    c += ringC * 0.20 * exp(-pow(r / (hs * 1.15), 4.0));
    vec2 bd = (p - u_beam.xy) / max(u_beam.z, 1.0); c += vec3(0.20, 0.45, 1.0) * exp(-dot(bd, bd) * 2.0) * u_beam.w * 0.045;
    c *= u_rail.z;
    o = vec4(c, max(c.r, max(c.g, c.b)));
    return;
  }
  // the chamber: the inside of a vast sphere of curved panels, its pole on the view axis behind the helmet
  float F = diag * 0.34;
  float th = atan(r / F), ang = atan(d.y, d.x);
  float rows = th * 15.0, row = floor(rows), fr = fract(rows);
  float cnt = 44.0;
  float cols = ang / 6.2831853 * cnt + 0.5 * mod(row, 2.0), fc = fract(cols);
  float wr = 15.0 * F / (F * F + r * r) / u_dpr * 1.25, wc = cnt / 6.2831853 / (r * u_dpr) * 1.25;
  float sr = 1.0 - smoothstep(0.0, 1.0, min(fr, 1.0 - fr) / wr), sc = 1.0 - smoothstep(0.0, 1.0, min(fc, 1.0 - fc) / wc);
  float seam = max(sr, sc * step(wc, 0.35)) * smoothstep(0.05 * diag, 0.22 * diag, r);
  float pid = h12(vec2(row, floor(cols) + 7.0));
  float bevel = (0.55 + 0.45 * smoothstep(0.0, 0.6, fr)) * (1.0 - 0.35 * fr);
  float lit = 0.35 + 0.65 * exp(-th * 1.4);
  vec3 col = vec3(0.004, 0.009, 0.024);
  col += vec3(0.010, 0.024, 0.062) * (0.6 + 0.6 * pid) * bevel * lit;
  col += vec3(0.05, 0.13, 0.36) * exp(-r / (0.22 * diag)) * 0.55;          // the luminous core behind the helmet
  col += vec3(0.30, 0.55, 1.0) * seam * (0.035 + ringL * 0.9) * lit;      // seams catch the rings as they pass
  col += vec3(0.06, 0.14, 0.4) * ringL * (0.6 + 0.6 * pid) * bevel * 0.35; // panels lit by the wave
  // the globe of minds: a glassy dark sphere with a thin atmosphere
  vec2 gd = (p - u_globe.xy) / max(u_globe.z, 1.0); float gr = length(gd);
  float inside = 1.0 - smoothstep(0.985, 1.0, gr);
  col *= mix(1.0, 0.5, inside * u_globe.w);
  col += vec3(0.015, 0.04, 0.11) * inside * u_globe.w * (0.25 + 0.75 * pow(gr, 4.0));
  col += vec3(0.25, 0.55, 1.0) * u_globe.w * (exp(-pow((gr - 1.0) / 0.005, 2.0)) * 0.16 + step(1.0, gr) * exp(-(gr - 1.0) * 16.0) * 0.06);
  col += ringC;
  vec2 vq = (p - u_res * 0.5) / u_res; col *= 1.0 - 0.55 * smoothstep(0.32, 0.78, length(vq * vec2(1.0, 0.85)));
  col += (h12(gl_FragCoord.xy + fract(u_t) * 61.0) - 0.5) / 255.0;
  float cov = 1.0 - smoothstep(u_cover - (0.05 * diag + 12.0), u_cover, r);
  float keep = 1.0 - u_rail.y * smoothstep(u_rail.x - 64.0, u_rail.x - 24.0, p.y);
  float A = cov * keep * u_rail.z;
  vec3 outer = ringC * (1.0 - cov) * u_rail.z;                             // rings keep going over the page
  vec3 c = max(col, 0.0) * A + outer;
  o = vec4(c, clamp(A + max(outer.r, max(outer.g, outer.b)), 0.0, 1.0));
}`;

const VS_PT = `#version 300 es
precision highp float;
in vec3 a_pos; in vec4 a_s;
uniform vec2 u_res; uniform float u_dpr; uniform mat3 u_rot; uniform mat3 u_rotF; uniform vec3 u_gc; uniform vec3 u_cam;
uniform vec4 u_life; uniform float u_t; uniform vec4 u_h; uniform float u_front; uniform vec4 u_beam; uniform float u_size; uniform vec4 u_spec;
out vec3 v_col; out float v_a; out float v_ring; out float v_soft; out float v_k;
void main(){
  float type = a_s.y, ph = a_s.z * 6.2831853, diag = length(u_res);
  vec3 p = a_pos;
  if (type > 2.5) {                                        // deep field: slow drift toward the camera, wrapping
    float span = 6.6, z0 = ${CAM_D.toFixed(1)} - 7.4;
    p.z = z0 + mod(p.z - z0 + u_t * 0.045, span);
    p += 0.05 * vec3(sin(u_t * 0.13 + ph), cos(u_t * 0.11 + ph * 1.3), 0.0);
    p = u_rotF * p;
  } else {
    p *= 1.0 + 0.012 * sin(u_t * 0.7 + ph);
    p = u_rot * p;
  }
  bool front = p.z >= 0.0;
  float depth = u_cam.z - p.z;
  if ((u_life.w > 0.0) != front || depth < 0.35) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 sp = u_gc.xy + vec2(p.x - u_cam.x, -(p.y - u_cam.y)) * u_gc.z / depth;
  // collapse: drawn back into the helmet, swirling
  float k = clamp(u_life.z * 1.5 - a_s.w * 0.5, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k);
  vec2 q = sp - u_h.xy; float ca = cos(k * 1.4), sa = sin(k * 1.4);
  sp = u_h.xy + mat2(ca, sa, -sa, ca) * q * (1.0 - k);
  // ignition as the wavefront passes
  float dist = length(sp - u_h.xy);
  float e = (u_front - dist - a_s.w * 0.12 * diag) / (0.16 * diag);
  float alive = clamp(e * 3.0, 0.0, 1.0), flare = e > 0.0 ? exp(-e * 3.0) * 2.2 : 0.0;
  float persp = u_cam.z / depth;
  float size = u_size * (0.55 + 0.8 * a_s.x) * persp;
  vec3 col = vec3(0.80, 0.90, 1.0);
  float a = 0.62, ring = 0.0, soft = 0.0;
  float tw = 0.78 + 0.22 * sin(u_t * (1.3 + a_s.x * 3.0) + ph);
  vec2 bd = (sp - u_beam.xy) / max(u_beam.z, 1.0); float hl = exp(-dot(bd, bd) * 2.4) * u_beam.w;
  if (type > 2.5) {
    col = vec3(0.55, 0.74, 1.0); a = 0.30;
    soft = smoothstep(2.2, 0.9, depth) + smoothstep(5.0, 8.0, depth) * 0.6;
    size *= 1.0 + soft * 5.0; a *= 1.0 - soft * 0.6;
    a *= smoothstep(0.35, 1.1, depth);
  } else {
    float facing = smoothstep(-1.0, 1.0, p.z);
    a *= mix(0.22, 1.0, facing);
    if (type > 1.5) {                                      // the four films' mutants
      col = vec3(1.0, 0.22, 0.16); size = u_size * 2.0 * persp; a = mix(0.45, 1.15, facing);
      float lt = u_life.x - (a_s.w < 0.5 ? u_spec.x : a_s.w < 1.5 ? u_spec.y : a_s.w < 2.5 ? u_spec.z : u_spec.w);
      ring = lt > -0.4 ? (0.75 + 0.25 * sin(u_t * 5.0 + ph)) : 0.0;
      a *= 0.85 + 0.15 * sin(u_t * 3.0 + ph);
    } else if (type > 0.5) {
      col = vec3(1.0, 0.20, 0.14); size *= 1.55; a *= 1.05 * (0.8 + 0.2 * sin(u_t * 2.1 + ph));
      ring = smoothstep(0.35, 0.8, hl);
    }
    a *= 1.0 + hl * 1.6; size *= 1.0 + hl * 0.5;
    if (front) { vec2 hd = (sp - u_h.xy) / max(u_h.z, 1.0); a *= mix(0.5, 1.0, smoothstep(0.45, 1.0, length(hd * vec2(1.0, 1.15)))); }
  }
  a *= tw * alive * (1.0 + flare) * u_life.y * (1.0 + k * 1.5);
  size *= (1.0 + flare * 0.6) * (1.0 - 0.7 * k);
  float spr = size * (4.0 + ring * 4.0);
  v_col = col; v_a = a; v_ring = ring; v_soft = clamp(soft, 0.0, 1.0); v_k = 4.0 / (4.0 + ring * 4.0);
  gl_PointSize = clamp(spr * u_dpr, 0.0, 160.0);
  gl_Position = vec4(sp.x / u_res.x * 2.0 - 1.0, 1.0 - sp.y / u_res.y * 2.0, 0.0, 1.0);
}`;

const FS_PT = `#version 300 es
precision highp float;
in vec3 v_col; in float v_a; in float v_ring; in float v_soft; in float v_k;
out vec4 o;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float d2 = dot(q, q); if (d2 > 1.0) discard;
  vec2 qc = q / v_k; float c2 = dot(qc, qc);
  float core = mix(exp(-c2 * 26.0), exp(-c2 * 2.2) * 0.42, v_soft);
  float halo = exp(-c2 * 4.0) * 0.16 * (1.0 - v_soft);
  float ring = v_ring * (1.0 - smoothstep(0.0, 0.07, abs(sqrt(d2) - 0.74))) * 0.55;
  vec3 c = v_col * (core + halo + ring) * v_a + vec3(1.0) * core * core * v_a * 0.45 * (1.0 - v_soft);
  o = vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
}`;

function compile(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, a); gl.attachShader(p, b); gl.bindAttribLocation(p, 0, 'a_pos'); gl.bindAttribLocation(p, 1, 'a_s'); gl.linkProgram(p);
  gl.deleteShader(a); gl.deleteShader(b);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const U = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i), nm = info.name.replace(/\[0\]$/, ''); U[nm] = gl.getUniformLocation(p, info.name); }
  return { p, U };
}

function makeGL(canvas, minds) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const bg = compile(gl, VS_QUAD, FS_BG), pt = compile(gl, VS_PT, FS_PT);
  const empty = gl.createVertexArray(), vao = gl.createVertexArray(), b0 = gl.createBuffer(), b1 = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, b0); gl.bufferData(gl.ARRAY_BUFFER, minds.pos, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, minds.seed, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { gl, canvas, bg, pt, empty, vao, bufs: [b0, b1], count: minds.count, blank: false };
}
function freeGL(L) {
  if (!L) return; const gl = L.gl;
  try { if (!gl.isContextLost()) { gl.deleteProgram(L.bg.p); gl.deleteProgram(L.pt.p); gl.deleteVertexArray(L.empty); gl.deleteVertexArray(L.vao); L.bufs.forEach((b) => gl.deleteBuffer(b)); } gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
}

function glow(r, g, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.18, `rgba(${r},${g},${b},.55)`); gr.addColorStop(0.5, `rgba(${r},${g},${b},.12)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
}

/* ------------------------------------------------------------------------------------------------ */
/* The power                                                                                        */
/* ------------------------------------------------------------------------------------------------ */
const SHOW_TEXT = false; // no labels or instruction text over the effect

export default {
  name: 'Cerebro',
  label: 'Find mutants',
  hint: { hand: 'Hold your palm still', pointer: 'Press Find mutants, or press and hold', touch: 'Tap Find mutants, or press and hold' },
  sfx: ['cerebro-swell', 'shimmer'],
  vfx: [],
  create(host) {
    const RM = !!host.reduced;
    const IDLE = 0, ON = 1, OFF = 2;
    let state = IDLE, T = 0, C = 0, offDur = 1.15, endAt = 7.5, t = 0, dead = false, fired = 0, releasing = false;
    let charge = 0, armed = true, coolT = 1.2, ptrDownT = -1, ptrX0 = 0, ptrY0 = 0, wasDown = false, lastPX = 0, lastPY = 0;
    let yawUser = 0, yawAuto = 0, yawVel = 0, pitchUser = 0, camX = 0, camY = 0, beamX = 0, beamY = 0, beamS = 0, idleA = 0, filA = 0;
    let swell = null, stations = [], stT = -1, minds = null, U = null, O = null, glFail = false, labelsFont = '600 10px sans-serif';
    const rings = []; for (let i = 0; i < 6; i++) rings.push({ t0: -99, s: 0, dir: 1, dur: 2.4 });
    const ringU = new Float32Array(24), rot = new Float32Array(9), rotF = new Float32Array(9), spec = new Float32Array(4);
    const taps = []; for (let i = 0; i < 4; i++) taps.push({ x: 0, y: 0, t0: -99 });
    const H = { x: 0, y: 0, s: 0 }, G = { x: 0, y: 0, r: 0, f: 0 };
    const sp = { x: 0, y: 0, z: 0 };

    // layers: under (chamber + far minds), over (bloom + near minds), over (2D strokes)
    const cvU = host.layer({ z: 'under', dpr: Math.min(host.dpr, 1.5) });
    const cvO = host.layer({ z: 'over' });
    const cv2 = host.layer({ z: 'over' });
    const g2 = cv2.getContext('2d');
    const sprB = glow(90, 160, 255), sprW = glow(225, 240, 255), sprR = glow(255, 60, 45);
    try { const m = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim(); if (m) labelsFont = `600 10px ${m}`; } catch {}

    // filaments (idle): strands from the crown that reach toward the hand
    const NF = 7, NS = 16, fil = [], fp = new Float32Array(NS * 2), R0 = rng(77);
    for (let i = 0; i < NF; i++) fil.push({ bow: (i / (NF - 1) - 0.5) * 1.5 + (R0() - 0.5) * 0.5, ph: R0() * 10, sp: 0.22 + R0() * 0.2, a: 0.55 + R0() * 0.45 });

    function initGL() {
      if (U || glFail || dead) return;
      try {
        const n = host.mobile ? 5200 : 9000;
        minds = buildMinds(n, host.mobile ? 650 : 1300);
        U = makeGL(cvU, minds); O = makeGL(cvO, minds);
        if (!U || !O) throw new Error('no webgl2');
      } catch (e) { console.warn('cerebro: gl', e); glFail = true; freeGL(U); freeGL(O); U = O = null; }
    }
    const initTimer = setTimeout(initGL, 160);

    function readStations() {
      try {
        const all = host.stations() || [];
        stations = all.filter((s) => XIDS.includes(s.id) || s.universe === 'fox').sort((a, b) => a.x - b.x)
          .map((s, i) => ({ id: s.id, x: s.x, y: s.y, r: Math.max(8, s.r || 14), lt: 2.15 + i * 0.32, sx: 0, sy: 0, sz: 0, played: false, lx: 0, ly: 0 }));
      } catch { stations = []; }
      for (let j = 0; j < 4; j++) { const s = stations.find((q) => q.id === XIDS[j]); spec[j] = s ? s.lt : 99; }
    }

    function addRing(s, dur, dir = 1) {
      let best = rings[0];
      for (const r of rings) if (r.t0 + r.dur < best.t0 + best.dur) best = r; // reuse the one that finished first
      best.t0 = t; best.s = s; best.dir = dir; best.dur = dur;
    }

    function activate() {
      if (state === ON) { addRing(0.55, 2.4); endAt = Math.min(Math.max(endAt, T + 3), 14); return; }
      initGL();
      if (glFail) { host.say('Cerebro is offline here.', 1800); return; }
      state = ON; T = 0; C = 0; fired = 0; endAt = 7.5; armed = false; charge = 0;
      yawUser = 0; yawVel = 0; pitchUser = 0; yawAuto = 0;
      readStations();
      host.unveil(1, 500); host.cinematic(true);
      swell?.stop(200); swell = host.sfx('cerebro-swell', { vol: 0.95 });
    }
    function powerDown(fast) {
      if (state !== ON) { if (state === OFF && fast) offDur = Math.min(offDur, 0.7); return; }
      state = OFF; C = 0; offDur = fast ? 0.7 : RM ? 1.0 : 1.15;
      for (let i = 0; i < 3; i++) setTimeout(() => { if (!dead) addRing(0.5 - i * 0.12, offDur * 0.9, -1); }, i * 110);
      host.sfx('shimmer', { vol: 0.32, rate: 0.62 });
      swell?.stop(900); swell = null;
    }
    function finish() {
      state = IDLE; C = 0; coolT = 2.5;
      host.cinematic(false); host.hint(null);
      for (const r of rings) r.s = 0;
    }

    /* ---------- per-frame ---------- */
    function frame(dt, inp) {
      if (dead) return;
      dt = Math.min(Math.max(dt || 0, 0), 0.05); t += dt;
      const W = host.W, Hh = host.H, diag = Math.hypot(W, Hh);
      const h = host.hero(); H.x = h.x || W / 2; H.y = h.y || Hh / 2; H.s = h.s || Math.min(W, Hh) * 0.5;
      const has = !!inp && inp.src != null && !releasing;
      const px = has ? (inp.src === 'hand' ? inp.tip.x : inp.x) : 0, py = has ? (inp.src === 'hand' ? inp.tip.y : inp.y) : 0;

      // globe placement: around the helmet (desktop); centred lower on tall phones so it fills the screen
      const tall = Hh > W * 1.2;
      G.r = tall ? Math.min(W * 0.58, Hh * 0.3) : Math.min(Hh * 0.5, W * 0.42);
      G.x = H.x; G.y = tall ? Math.max(H.y, Hh * 0.4) : H.y;
      G.f = G.r * Math.sqrt(CAM_D * CAM_D - 1);

      /* --- activation logic --- */
      coolT -= dt;
      if (state === IDLE) {
        const still = has && inp.src === 'hand' && inp.pose === 'open' && Math.hypot(inp.vx, inp.vy) < Math.max(70, (inp.palm || 90) * 1.1);
        if (!still && has && inp.src === 'hand' && (inp.pose !== 'open' || Math.hypot(inp.vx, inp.vy) > 260)) armed = true;
        if (coolT <= 0 && still && (armed || coolT < -1.5)) charge += dt; else charge = Math.max(0, charge - dt * 2.5);
        if (charge >= 1) { charge = 0; activate(); }
      }
      // pointer press tracking (hold ring + drag)
      const down = has && inp.src === 'pointer' && inp.down;
      if (down && !wasDown) { ptrDownT = t; ptrX0 = inp.x; ptrY0 = inp.y; lastPX = inp.x; lastPY = inp.y; }
      if (!down) ptrDownT = -1; else if (Math.hypot(inp.x - ptrX0, inp.y - ptrY0) > 24) ptrDownT = -2;
      wasDown = down;

      /* --- timeline --- */
      if (state === ON) {
        T += dt;
        if (!(fired & 1) && T >= 0.32) {
          fired |= 1;
          if (!RM) { host.flash('#bfe0ff', 0.26, 650); host.shake(3, 650); }
          addRing(1.0, 2.6); setTimeout(() => !dead && state === ON && addRing(0.7, 2.6), 170); setTimeout(() => !dead && state === ON && addRing(0.5, 2.6), 380);
        }
        if (!(fired & 2) && T >= 0.95) { fired |= 2; host.sfx('shimmer', { vol: 0.55 }); }
        if (!(fired & 4) && T >= 1.9) { fired |= 4; readStations(); }
        for (const s of stations) if (!s.played && T >= s.lt) { s.played = true; host.sfx('shimmer', { vol: 0.42, rate: 1 + 0.11 * stations.indexOf(s), pan: clamp(s.x / W * 2 - 1, -1, 1) * 0.6 }); }
        const sayAt = (stations.length ? stations[stations.length - 1].lt : 2.6) + 0.35;
        if (!(fired & 8) && T >= sayAt) { fired |= 8; host.say('Mutants found.', 2600); }
        if (T > 3 && !RM && ((T - 3) % 1.6) < dt) addRing(0.32, 2.8);
        const dragging = down && ptrDownT === -2;
        if (T >= endAt && !(dragging && T < 14)) powerDown(false);
      } else if (state === OFF) {
        C += dt / offDur;
        if (C >= 0.55 && !(fired & 16)) { fired |= 16; host.unveil(0, 600); host.heroPulse(); }
        if (C >= 1) finish();
      }

      /* --- steering: hand position turns the globe; pointer drag spins it --- */
      if (state !== IDLE) {
        yawAuto += dt * (RM ? 0.025 : 0.06);
        if (has && inp.src === 'hand') { yawUser += ((px / W - 0.5) * 2.3 - yawUser) * (1 - Math.exp(-dt * 3)); pitchUser += ((py / Hh - 0.5) * 0.6 - pitchUser) * (1 - Math.exp(-dt * 3)); }
        else if (down) {
          const k = 5.4 / Math.max(G.r, 120), dx = (inp.x - lastPX) * k;
          yawUser += dx; yawVel += (dx / Math.max(dt, 1e-3) - yawVel) * 0.3; pitchUser = clamp(pitchUser + (inp.y - lastPY) * k * 0.5, -0.5, 0.5);
        } else { yawUser += yawVel * dt; yawVel *= Math.exp(-dt * 2.2); }
        if (down) { lastPX = inp.x; lastPY = inp.y; }
        const cx = has ? (px / W - 0.5) * 0.14 : 0, cy = has ? -(py / Hh - 0.5) * 0.1 : 0;
        camX += (cx - camX) * (1 - Math.exp(-dt * 2.5)); camY += (cy - camY) * (1 - Math.exp(-dt * 2.5));
        // the search beam follows the hand / pointer, or wanders the globe on its own
        const bx = has ? px : G.x + Math.cos(t * 0.5) * G.r * 0.55, by = has ? py : G.y + Math.sin(t * 0.37) * G.r * 0.4;
        if (beamS === 0) { beamX = bx; beamY = by; }
        beamX += (bx - beamX) * (1 - Math.exp(-dt * 6)); beamY += (by - beamY) * (1 - Math.exp(-dt * 6));
        beamS = Math.max(0.001, sstep(1.4, 2.4, T) * (has ? 1 : 0.7) * (state === OFF ? 1 - C : 1));
      } else beamS = 0;

      draw2D(dt, inp, has, px, py, W, Hh, diag);
      if (state !== IDLE && U && O) drawGL(W, Hh, diag);
      else clearGL();
    }

    function setRot(out, yaw, pitch) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), s = Math.sin(pitch);
      // row-major Rx(pitch) * Ry(yaw)
      out[0] = cy; out[1] = 0; out[2] = sy;
      out[3] = s * sy; out[4] = cp; out[5] = -s * cy;
      out[6] = -cp * sy; out[7] = s; out[8] = cp * cy;
    }
    // project a unit-sphere point with the current rotation (mirrors the vertex shader, minus drift)
    function project(lon, lat) {
      const a = lon * DEG, b = lat * DEG, x = Math.cos(b) * Math.sin(a), y = Math.sin(b), z = Math.cos(b) * Math.cos(a);
      const X = rot[0] * x + rot[1] * y + rot[2] * z, Y = rot[3] * x + rot[4] * y + rot[5] * z, Z = rot[6] * x + rot[7] * y + rot[8] * z;
      const d = CAM_D - Z; sp.x = G.x + (X - camX) * G.f / d; sp.y = G.y - (Y - camY) * G.f / d; sp.z = Z;
    }

    function ringRadius(r, diag) { const a = (t - r.t0) / r.dur; return r.dir > 0 ? diag * 1.15 * eOut(a) : diag * 1.1 * (1 - eIn(a)); }

    function drawGL(W, Hh, diag) {
      setRot(rot, YAW0 + yawAuto + yawUser, PITCH0 + pitchUser);
      setRot(rotF, (yawUser + yawAuto) * 0.3, pitchUser * 0.3);
      const cover = state === ON ? diag * 1.15 * eOut((T - 0.3) / (RM ? 1.6 : 1.35)) * (T > 0.3 ? 1 : 0) : diag * 1.15 * (1 - eIn(C / 0.95));
      const front = state === ON ? cover : diag * 1.2;
      for (let i = 0; i < 6; i++) {
        const r = rings[i], a = (t - r.t0) / r.dur, on = a >= 0 && a < 1 && r.s > 0;
        ringU[i * 4] = on ? ringRadius(r, diag) : 0;
        ringU[i * 4 + 1] = on ? r.s * (r.dir > 0 ? Math.pow(1 - a, 1.6) : Math.sin(a * Math.PI)) * (RM ? 0.6 : 1) : 0;
        ringU[i * 4 + 2] = 1.6 + ringU[i * 4] * 0.004;
        ringU[i * 4 + 3] = r.dir;
      }
      const alpha = state === ON ? 1 : 1 - sstep(0.75, 1, C);
      const globeA = state === ON ? sstep(0.7, 1.8, T) : 1 - sstep(0, 0.5, C);
      const life3 = state === OFF ? C : 0;
      let railY = Hh; for (const s of stations) railY = Math.min(railY, s.y);
      const pulse = state === ON ? 0.5 + 0.5 * Math.sin(t * 2.2) * sstep(0.3, 1.2, T) + Math.exp(-Math.max(0, T - 0.32) * 3) * (T > 0.32 ? 1.2 : T / 0.32 * 0.6) : 1 - C;
      const gcx = G.x - camX * G.f / CAM_D, gcy = G.y + camY * G.f / CAM_D; // the silhouette radius is G.r by construction of G.f
      for (const L of [U, O]) {
        const gl = L.gl; if (gl.isContextLost()) continue;
        const cw = L.canvas.width, ch = L.canvas.height, dpr = cw / W, under = L === U;
        gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); L.blank = false;
        // backdrop
        const b = L.bg; gl.useProgram(b.p);
        gl.uniform2f(b.U.u_res, W, Hh); gl.uniform1f(b.U.u_dpr, dpr); gl.uniform4f(b.U.u_h, H.x, H.y, H.s * 0.42, pulse);
        gl.uniform1f(b.U.u_cover, cover); gl.uniform4fv(b.U.u_ring, ringU);
        gl.uniform4f(b.U.u_globe, gcx, gcy, G.r, globeA);
        gl.uniform3f(b.U.u_rail, railY, 0.5, alpha); gl.uniform1f(b.U.u_t, t); gl.uniform1f(b.U.u_mode, under ? 0 : 1);
        gl.uniform4f(b.U.u_beam, beamX, beamY, G.r * 0.34, beamS);
        if (under) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
        gl.bindVertexArray(L.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
        // minds
        const P = L.pt; gl.useProgram(P.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform2f(P.U.u_res, W, Hh); gl.uniform1f(P.U.u_dpr, dpr);
        gl.uniformMatrix3fv(P.U.u_rot, true, rot); gl.uniformMatrix3fv(P.U.u_rotF, true, rotF);
        gl.uniform3f(P.U.u_gc, G.x, G.y, G.f); gl.uniform3f(P.U.u_cam, camX, camY, CAM_D);
        gl.uniform4f(P.U.u_life, T, alpha, life3, under ? -1 : 1);
        gl.uniform1f(P.U.u_t, t); gl.uniform4f(P.U.u_h, H.x, H.y, H.s * 0.36, 0); gl.uniform1f(P.U.u_front, front);
        gl.uniform4f(P.U.u_beam, beamX, beamY, G.r * 0.3, beamS); gl.uniform1f(P.U.u_size, clamp(G.r / 190, 1.3, 2.6));
        gl.uniform4fv(P.U.u_spec, spec);
        gl.bindVertexArray(L.vao); gl.drawArrays(gl.POINTS, 0, L.count); gl.bindVertexArray(null);
      }
    }
    function clearGL() {
      for (const L of [U, O]) { if (!L || L.blank) continue; const gl = L.gl; gl.viewport(0, 0, L.canvas.width, L.canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); L.blank = true; }
    }

    /* ---------- 2D: aura, filaments, charge, station locks, tethers ---------- */
    function sprite(img, x, y, r, a) { if (a <= 0.003) return; g2.globalAlpha = Math.min(1, a); g2.drawImage(img, x - r, y - r, r * 2, r * 2); }
    function circle(x, y, r, a, w, col) { if (a <= 0.003 || r <= 0) return; g2.globalAlpha = Math.min(1, a); g2.strokeStyle = col; g2.lineWidth = w; g2.beginPath(); g2.arc(x, y, r, 0, TAU); g2.stroke(); }

    function draw2D(dt, inp, has, px, py, W, Hh, diag) {
      const cw = cv2.width, ch = cv2.height, k = cw / W;
      g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, cw, ch); g2.setTransform(k, 0, 0, ch / Hh, 0, 0);
      g2.globalCompositeOperation = 'lighter'; g2.lineCap = 'round';
      const s = H.s, hx = H.x - 0.05 * s, hy = H.y + 0.02 * s;
      // idle presence fades out while Cerebro runs
      const idleT = state === IDLE && !releasing ? 1 : 0;
      idleA += (idleT - idleA) * (1 - Math.exp(-dt * (idleT ? 1.6 : 6)));
      const near = has ? sstep(1.9 * s, 0.4 * s, Math.hypot(px - hx, py - hy)) : 0;
      const focus = state === IDLE ? clamp(charge, 0, 1) : 0;
      // the helmet's circuitry: a cold glow breathing inside it, brighter as the hand comes near / charges
      const breathe = 0.5 + 0.5 * Math.sin(t * 1.3);
      sprite(sprB, hx, hy, s * 0.62, idleA * (0.10 + 0.05 * breathe + 0.10 * near + 0.35 * focus));
      sprite(sprW, hx, hy - s * 0.05, s * 0.22, idleA * (0.03 + 0.04 * breathe + 0.2 * focus));
      // a slow sonar ring every few seconds
      const sp5 = (t % 4.8) / 2.4;
      if (sp5 < 1) circle(hx, hy, s * (0.3 + 0.55 * eOut(sp5)), idleA * 0.16 * Math.pow(1 - sp5, 1.5), 1, 'rgb(150,200,255)');

      // filaments
      filA += ((has || state === IDLE ? 1 : 0) * idleA - filA) * (1 - Math.exp(-dt * 3));
      if (filA > 0.01) {
        const reach = has ? clamp(1.2 - Math.hypot(px - hx, py - hy) / (2.2 * s), 0.38, 0.92) * (1 - focus) + focus : 0.5;
        for (let i = 0; i < NF; i++) {
          const F = fil[i], ang = -Math.PI * (0.86 - 0.72 * i / (NF - 1));
          const ox = hx + Math.cos(ang) * s * 0.27, oy = hy + 0.03 * s + Math.sin(ang) * s * 0.27;
          let ex, ey;
          if (has) { ex = px; ey = py; } else { ex = ox + Math.cos(ang) * s * 0.55 + Math.sin(t * 0.3 + F.ph) * s * 0.1; ey = oy + Math.sin(ang) * s * 0.5 - s * 0.08 + Math.cos(t * 0.23 + F.ph) * s * 0.06; }
          const dx = ex - ox, dy = ey - oy, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
          const tt = RM ? t * 0.4 : t;
          for (let j = 0; j < NS; j++) {
            const u = j / (NS - 1) * reach, env = Math.sin(Math.min(1, u / Math.max(reach, 0.01)) * Math.PI);
            const bow = Math.sin(u * Math.PI) * F.bow * L * 0.2 * (1 - focus * 0.8);
            const wob = (Math.sin(u * 7.1 - tt * F.sp * 6 + F.ph) * 0.6 + Math.sin(u * 13.3 + tt * F.sp * 4.3 + F.ph * 2) * 0.4) * Math.min(L, s) * 0.05 * (1 - focus * 0.7) * env;
            fp[j * 2] = ox + dx * u + nx * (bow + wob); fp[j * 2 + 1] = oy + dy * u + ny * (bow + wob);
          }
          const base = filA * F.a * (0.32 + 0.35 * near + 0.5 * focus);
          for (let pass = 0; pass < 2; pass++) {
            g2.strokeStyle = pass ? 'rgb(200,228,255)' : 'rgb(70,140,255)'; g2.lineWidth = pass ? 0.9 : 3.2;
            for (let j = 0; j < NS - 1; j++) {
              const e = Math.pow(Math.sin((j + 0.5) / (NS - 1) * Math.PI), 0.8);
              g2.globalAlpha = Math.min(1, base * e * (pass ? 0.75 : 0.12));
              g2.beginPath(); g2.moveTo(fp[j * 2], fp[j * 2 + 1]); g2.lineTo(fp[j * 2 + 2], fp[j * 2 + 3]); g2.stroke();
            }
          }
          // a pulse of thought running out along the strand
          const pu = ((tt * F.sp * 0.9 + F.ph) % 1) * (NS - 1), j0 = Math.min(NS - 2, pu | 0), f = pu - j0;
          const qx = fp[j0 * 2] + (fp[j0 * 2 + 2] - fp[j0 * 2]) * f, qy = fp[j0 * 2 + 1] + (fp[j0 * 2 + 3] - fp[j0 * 2 + 1]) * f;
          sprite(sprW, qx, qy, 5 + 4 * focus, base * Math.sin(pu / (NS - 1) * Math.PI) * 0.9);
        }
      }
      // charge: the palm held still (hand) or a press held (pointer)
      let cp = 0, cx = 0, cy = 0, cr = 0;
      if (state === IDLE && charge > 0.08 && has) { cp = charge; cx = inp.x; cy = inp.y; cr = (inp.palm || 90) * 0.85; }
      else if (state === IDLE && ptrDownT >= 0 && t - ptrDownT > 0.1) { cp = clamp((t - ptrDownT) / 0.45, 0, 1); cx = inp.x; cy = inp.y; cr = 30; }
      if (cp > 0) {
        circle(cx, cy, cr, 0.14 * idleA, 1, 'rgb(150,200,255)');
        g2.globalAlpha = 0.85 * idleA; g2.strokeStyle = 'rgb(215,236,255)'; g2.lineWidth = 1.6; g2.beginPath(); g2.arc(cx, cy, cr, -Math.PI / 2, -Math.PI / 2 + TAU * cp); g2.stroke();
        for (let i = 0; i < 3; i++) { const f = ((t * 1.4 + i / 3) % 1); circle(cx, cy, cr * (1.9 - f * 0.9), cp * (1 - f) * 0.25 * idleA, 1, 'rgb(150,200,255)'); }
        sprite(sprB, cx, cy, cr * 1.3, cp * 0.25 * idleA);
      }

      if (state !== IDLE) drawLocks(W, Hh, diag);
      // tap pings while Cerebro runs
      for (const p of taps) { const a = (t - p.t0) / 1.1; if (a >= 0 && a < 1) circle(p.x, p.y, 8 + eOut(a) * 90, (1 - a) * 0.5, 1.2, 'rgb(190,225,255)'); }
      g2.globalAlpha = 1; g2.globalCompositeOperation = 'source-over';
    }

    function drawLocks(W, Hh, diag) {
      if (!stations.length) return;
      const fade = state === ON ? 1 : 1 - sstep(0, 0.6, C);
      if (fade <= 0) return;
      const ids = XIDS; let lastR = -1e9, row = 0;
      g2.font = labelsFont; g2.textAlign = 'center'; g2.textBaseline = 'alphabetic';
      for (let i = 0; i < stations.length; i++) {
        const st = stations[i], lt = T - st.lt;
        const j = ids.indexOf(st.id); let mx = 0, my = 0, mz = 1;
        if (j >= 0) { project(XGEO[st.id][0], XGEO[st.id][1]); mx = sp.x; my = sp.y; mz = sp.z; }
        // tether: shoots from the mutant on the globe down to its station, then carries pulses
        const shoot = clamp((lt + 0.35) / 0.35, 0, 1);
        if (j >= 0 && shoot > 0) {
          const ta = fade * (mz >= 0 ? 1 : 0.35), x3 = st.x, y3 = st.y - st.r - 2;
          const x1 = mx, y1 = my + (y3 - my) * 0.5, x2 = x3, y2 = y3 - (y3 - my) * 0.45;
          for (let pass = 0; pass < 2; pass++) {
            g2.strokeStyle = pass ? 'rgb(205,230,255)' : 'rgb(80,150,255)'; g2.lineWidth = pass ? 1 : 3.5;
            g2.globalAlpha = ta * (pass ? 0.45 : 0.1);
            g2.beginPath(); g2.moveTo(mx, my);
            const n = 22; for (let q = 1; q <= n; q++) { const u = q / n * shoot, v = 1 - u; g2.lineTo(v * v * v * mx + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3, v * v * v * my + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3); }
            g2.stroke();
          }
          const u = shoot < 1 ? shoot : (lt * 0.7) % 1, v = 1 - u;
          const qx = v * v * v * mx + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3, qy = v * v * v * my + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3;
          sprite(sprW, qx, qy, 7, ta * 0.8);
          sprite(sprR, mx, my, 10, ta * 0.5 * shoot);
        }
        if (lt < 0) continue;
        const a = fade * sstep(0, 0.18, lt), x = st.x, y = st.y, r = st.r;
        // the lock: a cold halo, a red mind at the core, a hairline ring, and pings
        sprite(sprB, x, y, r * 4.6, a * 0.8);
        sprite(sprR, x, y, r * 1.5, a * 0.9);
        sprite(sprW, x, y, r * 2.4 * (1 + Math.exp(-lt * 5) * 1.5), a * (0.35 + Math.exp(-lt * 4) * 0.9));
        circle(x, y, r + 3, a * 0.9, 1.5, 'rgb(215,236,255)');
        for (let q = 0; q < 2; q++) { const ph = ((lt + q * 0.8) % 1.6) / 1.6; circle(x, y, r + 3 + eOut(ph) * r * 4.2, a * Math.pow(1 - ph, 2) * 0.7, 1.2, 'rgb(170,210,255)'); }
        // label, above the rail (desktop)
        if (!host.mobile) {
          const name = XNAME[st.id] || st.id, wdt = g2.measureText(name.toUpperCase()).width + 10;
          row = x - wdt / 2 < lastR + 6 ? row + 1 : 0; lastR = x + wdt / 2;
          g2.globalAlpha = a * sstep(0.1, 0.45, lt) * 0.9; g2.fillStyle = 'rgb(210,232,255)';
          SHOW_TEXT && g2.fillText(name.toUpperCase(), x, y - r - 30 - row * 15);
        }
      }
      // the instruction, quietly, once everything is found
      const ia = state === ON ? sstep(3.6, 4.2, T) * (1 - sstep(endAt - 0.6, endAt, T)) : 0;
      if (ia > 0.01) {
        g2.globalAlpha = ia * 0.55; g2.fillStyle = 'rgb(200,225,255)'; g2.font = labelsFont;
        SHOW_TEXT && g2.fillText((handMode ? 'SWEEP YOUR HAND  ·  CLOSE IT TO RELEASE' : 'DRAG TO SWEEP THE GLOBE').split('').join(' '), W / 2, Math.min(Hh * 0.9, (stations[0]?.y || Hh) - 64));
      }
    }
    let handMode = false;

    /* ---------- the instance ---------- */
    return {
      frame(dt, inp) { if (inp && inp.src) handMode = inp.src === 'hand'; frame(dt, inp); },
      event(ev) {
        if (dead) return false;
        const ty = ev.type;
        if (ty === 'push') { if (state === IDLE) activate(); else if (state === ON) addRing(0.6, 2.4); return true; }
        if (ty === 'hold') { if (state === IDLE) { activate(); return true; } return state === ON; }
        if (ty === 'holdend') return state !== IDLE;
        if (ty === 'clench') { if (state === ON) { powerDown(false); return true; } return false; }
        if (ty === 'back') { if (state === ON) { powerDown(false); return true; } return state === OFF; }
        if (state === ON && ty === 'tap') { const p = taps.reduce((a, b) => (a.t0 < b.t0 ? a : b)); p.x = ev.x; p.y = ev.y; p.t0 = t; return true; }
        if (state === ON && ty === 'swipe') { yawVel += (ev.dir || 1) * 1.6; return true; }
        if (state === ON && ty === 'throw') { yawVel += clamp((ev.vx || 0) / 900, -3, 3); return true; }
        if (state === ON && (ty === 'wave' || ty === 'spread' || ty === 'pull')) return true;
        return false;
      },
      trigger() { if (dead) return; if (state === OFF) return; activate(); },
      keepOpen() { return state !== IDLE; },
      resize() {},
      release() {
        releasing = true;
        if (state === ON) powerDown(true); else if (state === OFF) offDur = Math.min(offDur, 0.7);
        return state === IDLE ? 350 : 900;
      },
      destroy() {
        dead = true; clearTimeout(initTimer);
        swell?.stop(150); swell = null;
        if (state !== IDLE) { try { host.cinematic(false); host.unveil(0); host.hint(null); } catch {} }
        freeGL(U); freeGL(O); U = O = null; minds = null;
        try { g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, cv2.width, cv2.height); } catch {}
      },
    };
  },
};
