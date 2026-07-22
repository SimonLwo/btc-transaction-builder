import QRCode from 'qrcode';
import './style.css';
import { getConfirmedUtxos, getRecommendedFees } from './api.js';
import { btcToSats, satsToBtc } from './amount.js';
import { assertNativeSegwit, buildUnsignedPsbt, planTransaction } from './psbt.js';

let loadedUtxos = [];
let loadedSender = '';
const $ = (id) => document.getElementById(id);
const senderEl = $('sender');
const recipientEl = $('recipient');
const amountEl = $('amount');
const feeRateEl = $('feeRate');
const feePresetEl = $('feePreset');
const statusEl = $('status');
const psbtEl = $('psbt');
const summaryEl = $('summary');
const qrCodeEl = $('qrCode');
const qrStatusEl = $('qrStatus');

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'status error' : 'status';
}

function clearResult() {
  psbtEl.value = '';
  $('copy').disabled = true;
  summaryEl.classList.add('hidden');
  qrCodeEl.innerHTML = '';
  qrStatusEl.textContent = '构造后显示二维码';
}

function invalidateUtxos() {
  loadedUtxos = [];
  loadedSender = '';
  $('balance').textContent = '地址已改变，请重新查询';
  clearUtxoDisplay();
  clearResult();
}

function clearUtxoDisplay() {
  $('recentUtxos').replaceChildren();
  $('allUtxos').replaceChildren();
  $('allUtxosDetails').open = false;
  $('utxoPanel').classList.add('hidden');
}

function createUtxoItem(utxo, position) {
  const item = document.createElement('article');
  item.className = 'utxo-item';

  const main = document.createElement('div');
  main.className = 'utxo-main';
  const number = document.createElement('span');
  number.textContent = `#${position}`;
  const amount = document.createElement('span');
  amount.textContent = `${satsToBtc(BigInt(utxo.value))} BTC`;
  main.append(number, amount);

  const outpoint = document.createElement('div');
  outpoint.className = 'utxo-outpoint';
  outpoint.textContent = `${utxo.txid}:${utxo.vout}`;

  const meta = document.createElement('div');
  meta.className = 'utxo-meta';
  const block = utxo.status.block_height ? `区块 ${utxo.status.block_height}` : '已确认';
  const time = utxo.status.block_time
    ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
        .format(new Date(utxo.status.block_time * 1000))
    : '';
  meta.textContent = time ? `${block} · ${time}` : block;
  item.append(main, outpoint, meta);
  return item;
}

function showUtxos(utxos) {
  if (utxos.length === 0) {
    clearUtxoDisplay();
    return;
  }
  const sorted = [...utxos].sort((a, b) =>
    (b.status.block_height ?? 0) - (a.status.block_height ?? 0) ||
    (b.status.block_time ?? 0) - (a.status.block_time ?? 0));
  const recent = $('recentUtxos');
  const all = $('allUtxos');
  recent.replaceChildren(...sorted.slice(0, 5).map((utxo, index) => createUtxoItem(utxo, index + 1)));
  all.replaceChildren(...sorted.map((utxo, index) => createUtxoItem(utxo, index + 1)));
  $('allUtxosSummary').textContent = `显示全部 ${sorted.length} 个 UTXO`;
  $('allUtxosDetails').classList.toggle('hidden', sorted.length <= 5);
  $('allUtxosDetails').open = false;
  $('utxoPanel').classList.remove('hidden');
}

async function renderQr(text) {
  qrCodeEl.innerHTML = '';
  try {
    const dataUrl = await QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M', margin: 1, scale: 5, width: 256,
    });
    const image = document.createElement('img');
    image.src = dataUrl;
    image.alt = 'PSBT 二维码';
    qrCodeEl.appendChild(image);
    qrStatusEl.textContent = `二维码已生成 · 长度 ${text.length} 字符`;
  } catch {
    qrStatusEl.textContent = '二维码过长或生成失败，请使用复制按钮。';
  }
}

function showFeeRecommendations(fees) {
  const options = [
    ['fastestFee', '快速'], ['hourFee', '标准'], ['economyFee', '经济'],
  ];
  feePresetEl.innerHTML = options
    .map(([field, label]) => `<option value="${fees[field]}">${label} · ${fees[field]} sat/vB</option>`)
    .join('') + '<option value="custom">自定义</option>';
  feePresetEl.disabled = false;
  feeRateEl.value = fees.hourFee;
  $('customFeeField').classList.add('hidden');
  const distinctRates = new Set(options.map(([field]) => fees[field])).size;
  const queriedAt = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date());
  $('feeHint').textContent = distinctRates === 1
    ? `更新于 ${queriedAt}：当前网络较空闲，mempool.space 给出的所有档位恰好相同。`
    : `更新于 ${queriedAt}：这些是实时估算；网络较空闲时，多个档位相同是正常现象。`;
}

function updateFeePreview() {
  const previewEl = $('feePreview');
  if (!loadedSender || loadedSender !== senderEl.value.trim() || loadedUtxos.length === 0) {
    previewEl.textContent = '查询当前发送地址的 UTXO 后，可实时估算矿工费。';
    previewEl.className = 'fee-preview muted';
    return;
  }

  try {
    const amount = btcToSats(amountEl.value);
    const feeRate = Number(feeRateEl.value);
    if (amount <= 0n || !Number.isFinite(feeRate) || feeRate < 1 || feeRate > 10_000) {
      throw new Error('请填写有效金额和费率。');
    }
    const selection = planTransaction({
      sender: loadedSender,
      recipient: recipientEl.value.trim(),
      amount,
      feeRate,
      utxos: loadedUtxos,
    });
    previewEl.textContent = `预计矿工费：${selection.fee} sat（约 ${satsToBtc(selection.fee)} BTC，${selection.vbytes} vB）`;
    previewEl.className = 'fee-preview';
  } catch (error) {
    previewEl.textContent = error instanceof Error ? error.message : '暂时无法估算矿工费。';
    previewEl.className = 'fee-preview muted';
  }
}

async function loadData() {
  clearResult();
  try {
    setStatus('正在查询 UTXO 与建议费率……');
    const sender = senderEl.value.trim();
    assertNativeSegwit(sender);
    loadedUtxos = [];
    loadedSender = '';
    clearUtxoDisplay();

    const [utxos, fees] = await Promise.all([
      getConfirmedUtxos(sender),
      getRecommendedFees(),
    ]);
    // 请求期间用户可能修改地址；旧响应不能重新写入当前状态。
    if (senderEl.value.trim() !== sender) throw new Error('发送地址已改变，请重新查询。');

    loadedUtxos = utxos;
    loadedSender = sender;
    showFeeRecommendations(fees);
    const total = utxos.reduce((sum, utxo) => sum + BigInt(utxo.value), 0n);
    $('balance').textContent = `${utxos.length} 个已确认 UTXO，共 ${satsToBtc(total)} BTC`;
    showUtxos(utxos);
    updateFeePreview();
    setStatus('UTXO 与建议费率查询完成。');
  } catch (error) {
    loadedUtxos = [];
    loadedSender = '';
    $('balance').textContent = '查询失败';
    clearUtxoDisplay();
    setStatus(error instanceof Error ? error.message : '查询失败，请稍后重试。', true);
  }
}

function buildPsbt() {
  clearResult();
  try {
    const sender = senderEl.value.trim();
    const recipient = recipientEl.value.trim();
    assertNativeSegwit(sender);
    if (!loadedSender || loadedSender !== sender || loadedUtxos.length === 0) {
      throw new Error('请先为当前发送地址查询可用 UTXO。');
    }

    const amount = btcToSats(amountEl.value);
    if (amount <= 0n) throw new Error('发送金额必须大于 0。');
    const feeRate = Number(feeRateEl.value);
    if (!Number.isFinite(feeRate) || feeRate < 1 || feeRate > 10_000) {
      throw new Error('费率必须是 1 至 10000 之间的数字。');
    }

    const { base64, selection } = buildUnsignedPsbt({
      sender, recipient, amount, feeRate, utxos: loadedUtxos,
    });
    psbtEl.value = base64;
    $('copy').disabled = false;
    void renderQr(base64);
    summaryEl.innerHTML = `
      <strong>构造完成</strong><br>
      输入：${selection.selected.length} 个 UTXO，共 ${satsToBtc(selection.total)} BTC<br>
      收款：${satsToBtc(amount)} BTC<br>
      找零：${satsToBtc(selection.change)} BTC<br>
      矿工费：${selection.fee} sat（估算 ${selection.vbytes} vB，目标 ${feeRate} sat/vB）
    `;
    summaryEl.classList.remove('hidden');
    setStatus('未签名 PSBT 已生成。请在可信钱包中逐项核对后签名。');
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'PSBT 构造失败。', true);
  }
}

senderEl.addEventListener('input', () => {
  if (loadedSender && senderEl.value.trim() !== loadedSender) invalidateUtxos();
});
for (const element of [recipientEl, amountEl, feeRateEl]) {
  element.addEventListener('input', () => {
    clearResult();
    updateFeePreview();
  });
}
feePresetEl.addEventListener('change', () => {
  const isCustom = feePresetEl.value === 'custom';
  $('customFeeField').classList.toggle('hidden', !isCustom);
  if (!isCustom) feeRateEl.value = feePresetEl.value;
  clearResult();
  updateFeePreview();
  if (isCustom) feeRateEl.focus();
});
$('loadUtxos').addEventListener('click', loadData);
$('build').addEventListener('click', buildPsbt);
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(psbtEl.value);
    setStatus('PSBT 已复制。');
  } catch {
    setStatus('浏览器未允许复制，请手动选中 PSBT 文本。', true);
  }
});
