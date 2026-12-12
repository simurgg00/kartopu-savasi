// Kar Canavarı sunucusu: TikTok canlı yayınındaki yorum, beğeni ve hediyeleri oyuna iletir.
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');

const app = express();
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const send = (o) => {
  const m = JSON.stringify(o);
  wss.clients.forEach((c) => { if (c.readyState === 1) c.send(m); });
};

const USER = process.env.TIKTOK_USER;
const streaks = {}; // kişi+hediye -> son seri sayısı
let retrying = false;

const who = (d) => {
  const u = d.user || d;
  const uid = String(u.uniqueId || u.displayId || u.userId || u.id || u.nickname || '');
  return { uid, user: u.nickname || u.uniqueId || u.displayId || uid };
};

// Hediyenin jeton değeri (kütüphane sürümüne göre alan adı değişebiliyor)
const jeton = (d) => Number(
  (d.extendedGiftInfo && (d.extendedGiftInfo.diamond_count || d.extendedGiftInfo.diamondCount)) ||
  (d.giftDetails && d.giftDetails.diamondCount) ||
  (d.gift && d.gift.diamondCount) ||
  d.diamondCount || 0
);

function start() {
  retrying = false;
  const t = new TikTokLiveConnection(USER, { enableExtendedGiftInfo: true });

  t.on(WebcastEvent.CHAT, (d) => {
    const comment = d.comment || d.content || '';
    if (comment) send({ type: 'chat', ...who(d), comment });
  });

  t.on(WebcastEvent.LIKE, (d) => send({ type: 'like', ...who(d) }));

  t.on(WebcastEvent.GIFT, (d) => {
    const k = who(d);
    const rc = Number(d.repeatCount) || 1;
    const key = k.uid + ':' + d.giftId;
    const now = Date.now();
    const prev = streaks[key] && now - streaks[key].t < 15000 ? streaks[key] : null;
    let add;
    if (d.repeatEnd) {
      add = prev ? Math.max(0, rc - prev.n) : rc; // seri bitti: sayılmamış farkı ekle
      delete streaks[key];
    } else {
      add = prev && rc > prev.n ? rc - prev.n : rc; // sadece artışı say
      streaks[key] = { n: rc, t: now };
    }
    const birim = jeton(d);
    console.log('HEDİYE:', d.giftId, 'x' + rc, 'jeton=' + birim, 'eklenen=' + add);
    if (!birim) console.log('JETON DEĞERİ BULUNAMADI, 1 sayıldı. Alanlar:', Object.keys(d).join(','));
    if (add > 0) send({ type: 'gift', ...k, diamonds: (birim || 1) * add });
  });

  const retry = () => {
    if (retrying) return;
    retrying = true;
    setTimeout(start, 15000);
  };
  t.on(ControlEvent.DISCONNECTED, retry);
  t.on(ControlEvent.ERROR, (e) => console.log('Hata:', (e && (e.info || e.message)) || e));

  t.connect()
    .then(() => console.log('TikTok bağlandı:', USER))
    .catch((e) => { console.log('Bağlantı hatası:', e.message || e); retry(); });
}

if (USER) start(); else console.log('TIKTOK_USER tanımlı değil');

server.listen(process.env.PORT || 3000, () => console.log('Sunucu hazır'));
