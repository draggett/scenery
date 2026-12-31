// node js/live-voices.test.mjs: which voices to take, and how a connection that failed is told (js/live-voices.js)
import { blockedHint, choose, pathsTried } from './live-voices.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const stats = (l) => new Map(l.map((s) => [s.id, s])), L = { id: 'l', type: 'local-candidate', candidateType: 'host', protocol: 'udp', address: '10.0.0.77' };
const R = (id, address) => ({ id, type: 'remote-candidate', address }), P = (id, r, sent, back, state) => ({ id, type: 'candidate-pair', localCandidateId: 'l', remoteCandidateId: r, requestsSent: sent, responsesReceived: back, state });
const s = pathsTried(stats([L, R('a', '10.0.0.5'), R('b', '81.2.69.160'), P('p', 'a', 12, 0, 'failed'), P('q', 'b', 9, 3, 'succeeded')]));
t('each address told apart, asked and answered', /home address: 12 asked, 0 answered \(failed\)/.test(s) && /public address: 9 asked, 3 answered \(succeeded\)/.test(s) && /host\/udp/.test(s), s);
t('no address in it', !/\d+\.\d+\.\d+/.test(s), s); t('nothing yet', pathsTried(new Map()) === 'offered nothing; no address tried');
t('the loudest are taken', [...choose({ 1: [0.5, 0.1], 2: [0, 0], 3: [0.2, 0.9] }, new Set(), new Set(), 1)].join() === '3');
const droid = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0.0.0 Mobile Safari/537.36', none = 'the media server answered; subscriber offered host/udp, host/tcp; home address: 92 asked, 0 answered (in-progress); public address: 90 asked, 0 answered (in-progress)';
t('an Android phone that got no answer is told what to allow', /Chrome, Permissions, Nearby devices/.test(blockedHint(none, droid)));
t('Samsung\'s browser by its name', /Apps, Samsung Internet/.test(blockedHint(none, droid + ' SamsungBrowser/30')));
t('not when one address answered', blockedHint(none.replace('90 asked, 0', '90 asked, 12'), droid) === ''); t('not on an iPad', blockedHint(none, 'Mozilla/5.0 (Macintosh) Safari') === ''); t('not before anything was tried', blockedHint('the media server answered', droid) === '');
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
