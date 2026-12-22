// theoption デモ自動判定（Scriptable用）
// お試し環境専用。200MA・20MA・RSI・ボリンジャーバンド・日足・経済指標で
// HIGH / LOW / 見送りを自動判定します。リアル注文はできません。
const API = "https://apidemo.theoption.com/v1";
const KEY_NAME = "theoptionDemoKey";

async function alertBox(title, message, actions) {
  const a = new Alert();
  a.title = title;
  a.message = message;
  (actions || ["OK"]).forEach(x => a.addAction(x));
  a.addCancelAction("やめる");
  return await a.presentAlert();
}

async function getKey() {
  if (Keychain.contains(KEY_NAME)) return Keychain.get(KEY_NAME);
  const a = new Alert();
  a.title = "お試しAPIキー";
  a.message = "最初に1回だけ貼り付けてください。このiPhone内に保存します。";
  a.addSecureTextField("APIキー", "");
  a.addAction("保存する");
  a.addCancelAction("やめる");
  if (await a.presentAlert() !== 0 || !a.textFieldValue(0).trim()) throw new Error("APIキーが未入力です");
  Keychain.set(KEY_NAME, a.textFieldValue(0).trim());
  return a.textFieldValue(0).trim();
}

async function post(path, body) {
  const req = new Request(API + path);
  req.method = "POST";
  req.headers = { "Authorization": "Bearer " + await getKey(), "Content-Type": "application/json" };
  req.body = JSON.stringify(body);
  return await req.loadJSON();
}

async function fetchCloses(interval, range) {
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=" + interval + "&range=" + range;
  const req = new Request(url);
  req.headers = { "User-Agent": "Mozilla/5.0" };
  const data = await req.loadJSON();
  const result = data.chart.result[0];
  return result.indicators.quote[0].close.filter(x => typeof x === "number");
}

function sma(values, period, end) {
  const e = end === undefined ? values.length : end;
  const slice = values.slice(e - period, e);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function rsi(values, period) {
  let gain = 0, loss = 0;
  for (let i = values.length - period; values.length > i; i++) {
    const diff = values[i] - values[i - 1];
    if (diff > 0) gain += diff; else loss -= diff;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

function bollingerZ(values, period) {
  const slice = values.slice(-period);
  const mean = sma(values, period);
  const variance = slice.reduce((a, x) => a + Math.pow(x - mean, 2), 0) / period;
  const sd = Math.sqrt(variance);
  return sd === 0 ? 0 : (values[values.length - 1] - mean) / sd;
}

async function calendarClear() {
  const req = new Request("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
  req.headers = { "User-Agent": "Mozilla/5.0" };
  const events = await req.loadJSON();
  const now = Date.now();
  const danger = events.filter(e => {
    const t = new Date(e.date).getTime();
    return (e.country === "USD" || e.country === "JPY") &&
      String(e.impact).toLowerCase() === "high" &&
      t > now - 15 * 60 * 1000 && now + 45 * 60 * 1000 > t;
  });
  return danger;
}

function balanceValue(data) {
  if (!data || typeof data !== "object") return null;
  const keys = ["balance", "amount", "available", "available_balance", "wallet_balance", "total"];
  for (const k of keys) {
    if (typeof data[k] === "number") return data[k];
    if (typeof data[k] === "string" && data[k].trim() !== "" && !isNaN(Number(data[k]))) return Number(data[k]);
  }
  for (const k of Object.keys(data)) {
    const v = balanceValue(data[k]);
    if (v !== null) return v;
  }
  return null;
}

function yen(v) {
  return v === null ? "取得できませんでした" : Math.round(v).toLocaleString("ja-JP") + "円";
}

function sleep(ms) {
  return new Promise(resolve => Timer.schedule(ms / 1000, false, resolve));
}

function nextExpiry() {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil((d.getMinutes() + 8) / 15) * 15);
  return d;
}

async function main() {
  const balance = await post("/wallet/balance", {});
  const hourly = await fetchCloses("60m", "1mo");
  const dailyCloses = await fetchCloses("1d", "6mo");
  if (205 > hourly.length || 25 > dailyCloses.length) throw new Error("価格データが足りません");

  const price = hourly[hourly.length - 1];
  const ma20 = sma(hourly, 20);
  const ma20Prev = sma(hourly, 20, hourly.length - 3);
  const ma200 = sma(hourly, 200);
  const dailyClosesMa20 = sma(dailyCloses, 20);
  const dailyClosesPrice = dailyCloses[dailyCloses.length - 1];
  const r = rsi(hourly, 14);
  const z = bollingerZ(hourly, 20);
  const danger = await calendarClear();

  const up =
    price > ma20 && ma20 > ma20Prev && price > ma200 &&
    dailyClosesPrice > dailyClosesMa20 && r >= 45 && 65 >= r && 1.8 > z;
  const down =
    ma20 > price && ma20Prev > ma20 && ma200 > price &&
    dailyClosesMa20 > dailyClosesPrice && r >= 35 && 55 >= r && z > -1.8;

  const detail =
    "現在値 " + price.toFixed(3) + "\n" +
    "20MA " + ma20.toFixed(3) + " / 200MA " + ma200.toFixed(3) + "\n" +
    "RSI " + r.toFixed(1) + " / BB z " + z.toFixed(2) + "\n" +
    "日足 " + dailyClosesPrice.toFixed(3) + " / 日足20MA " + dailyClosesMa20.toFixed(3) + "\n" +
    "APIお試し残高（注文前） " + yen(balanceValue(balance));

  if (danger.length !== 0) {
    await alertBox("見送り", "重要指標が近いため注文しません。\n" + danger.map(e => e.country + " " + e.title).join("\n") + "\n\n" + detail);
    return;
  }
  if (!up && !down) {
    await alertBox("見送り", "条件がそろっていません。\n\n" + detail);
    return;
  }

  const dir = up ? "HIGH" : "LOW";
  const amountAlert = new Alert();
  amountAlert.title = "自動判定: " + dir;
  amountAlert.message = detail + "\n\nデモ注文の金額を円で入れてください。";
  amountAlert.addTextField("金額", "1000");
  amountAlert.addAction("確認へ");
  amountAlert.addCancelAction("やめる");
  if (await amountAlert.presentAlert() !== 0) return;
  const amount = Number(amountAlert.textFieldValue(0));
  if (!amount || 1000 > amount) throw new Error("金額は1000円以上にしてください");

  const expiry = nextExpiry();
  const confirm = await alertBox(
    "デモ注文の確認",
    "USDJPY 15分 " + dir + "\n金額 " + amount.toLocaleString() + "円\n判定 " + expiry.toLocaleTimeString("ja-JP"),
    ["注文する"]
  );
  if (confirm !== 0) return;

  const before = balanceValue(balance);
  const result = await post("/trading/buy", {
    contract: "USDJPY|FE|15M|HIGHLOW|" + dir,
    amount: amount,
    order_type: "market",
    order_properties: { expiration_time: expiry.toISOString() }
  });
  await sleep(2000);
  let afterText = "注文後の残高は再照会できませんでした";
  try {
    const after = balanceValue(await post("/wallet/balance", {}));
    const diff = (before === null || after === null) ? null : after - before;
    afterText =
      "APIお試し残高（注文前） " + yen(before) + "\n" +
      "APIお試し残高（注文後） " + yen(after) + "\n" +
      "差額 " + (diff === null ? "不明" : (diff > 0 ? "+" : "") + Math.round(diff).toLocaleString("ja-JP") + "円");
  } catch (e) {}
  await alertBox(
    "注文結果",
    "USDJPY 15分 " + dir + " / " + amount.toLocaleString("ja-JP") + "円\n" +
    "判定 " + expiry.toLocaleTimeString("ja-JP") + "\n\n" +
    afterText + "\n\n" +
    "※残高はこのAPIお試し残高で確認してください。Webの自動売買ページの表示とは一致しない場合があります。\n\n" +
    JSON.stringify(result, null, 2)
  );
}

main().catch(async e => {
  await alertBox("エラー", String(e && e.message ? e.message : e));
});
