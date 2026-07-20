import * as bitcoin from 'bitcoinjs-lib';
import QRCode from 'qrcode';
import './style.css';

const API = 'https://mempool.space/api';
const network = bitcoin.networks.bitcoin;
let loadedUtxos = [];

const $ = (id) => document.getElementById(id);
const senderEl = $('sender');
const recipientEl = $('recipient');
const amountEl = $('amount');
const feeRateEl = $('feeRate');
const statusEl = $('status');
const psbtEl = $('psbt');
const summaryEl = $('summary');
const qrCodeEl = $('qrCode');
const qrStatusEl = $('qrStatus');

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'status error' : 'status';
}

function clearQr() {
  qrCodeEl.innerHTML = '';
  qrStatusEl.textContent = '构造后显示二维码';
}

async function renderQr(text) {
  qrCodeEl.innerHTML = '';

  if (!text) {
    clearQr();
    return;
  }

  try {
    const dataUrl = await QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 1,
      scale: 5,
      width: 256,
    });

    const image = document.createElement('img');
    image.src = dataUrl;
    image.alt = 'PSBT 二维码';
    qrCodeEl.appendChild(image);
    qrStatusEl.textContent = `二维码已生成 · 长度 ${text.length} 字符`;
  } catch (error) {
    qrStatusEl.textContent = '二维码过长或生成失败，请使用复制按钮。';
  }
}

function assertNativeSegwit(address) {
  const decoded = bitcoin.address.fromBech32(address);
  if (decoded.prefix !== 'bc' || decoded.version !== 0 || decoded.data.length !== 20) {
    throw new Error('发送地址目前只支持主网 bc1q 原生隔离见证 P2WPKH 地址。');
  }
}

function btcToSats(value) {
  const normalized = String(value).trim();
  if (!/^\d+(\.\d{1,8})?$/.test(normalized)) {
    throw new Error('BTC 金额格式错误，最多 8 位小数。');
  }
  const [whole, fraction = ''] = normalized.split('.');
  return BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0'));
}

function satsToBtc(sats) {
  return (Number(sats) / 100_000_000).toFixed(8);
}

function estimateVbytes(inputCount, outputCount = 2) {
  // 仅针对 P2WPKH 输入的保守估算：约 68 vB/输入、31 vB/输出、10 vB 固定开销。
  return 10 + inputCount * 68 + outputCount * 31;
}

function selectUtxos(utxos, target, feeRate) {
  const sorted = [...utxos].sort((a, b) => b.value - a.value);
  const selected = [];
  let total = 0n;

  for (const utxo of sorted) {
    selected.push(utxo);
    total += BigInt(utxo.value);

    const feeWithChange = BigInt(Math.ceil(estimateVbytes(selected.length, 2) * feeRate));
    if (total >= target + feeWithChange) {
      const change = total - target - feeWithChange;
      if (change >= 294n) {
        return { selected, total, fee: feeWithChange, change, outputCount: 2 };
      }

      const feeWithoutChange = BigInt(Math.ceil(estimateVbytes(selected.length, 1) * feeRate));
      if (total >= target + feeWithoutChange) {
        return {
          selected,
          total,
          fee: total - target,
          change: 0n,
          outputCount: 1,
        };
      }
    }
  }

  throw new Error('余额不足以覆盖发送金额和矿工费。');
}

async function loadUtxos() {
  try {
    setStatus('正在查询 UTXO……');
    const sender = senderEl.value.trim();
    assertNativeSegwit(sender);

    const utxoResponse = await fetch(`${API}/address/${encodeURIComponent(sender)}/utxo`);

    if (!utxoResponse.ok) {
      throw new Error('mempool.space API 请求失败。');
    }

    const allUtxos = await utxoResponse.json();
    loadedUtxos = allUtxos.filter((u) => u.status?.confirmed);

    const total = loadedUtxos.reduce((sum, u) => sum + BigInt(u.value), 0n);
    $('balance').textContent = `${loadedUtxos.length} 个已确认 UTXO，共 ${satsToBtc(total)} BTC`;
    setStatus('查询完成。');
  } catch (error) {
    loadedUtxos = [];
    setStatus(error.message, true);
  }
}

function buildPsbt() {
  try {
    psbtEl.value = '';
    summaryEl.classList.add('hidden');
    clearQr();

    const sender = senderEl.value.trim();
    const recipient = recipientEl.value.trim();
    assertNativeSegwit(sender);
    bitcoin.address.toOutputScript(recipient, network);

    if (loadedUtxos.length === 0) {
      throw new Error('请先查询发送地址的 UTXO。');
    }

    const amount = btcToSats(amountEl.value);
    if (amount <= 0n) throw new Error('发送金额必须大于 0。');

    const feeRate = Number(feeRateEl.value);
    if (!Number.isFinite(feeRate) || feeRate < 1) throw new Error('费率必须至少为 1 sat/vB。');

    const selection = selectUtxos(loadedUtxos, amount, feeRate);
    const senderScript = bitcoin.address.toOutputScript(sender, network);
    const psbt = new bitcoin.Psbt({ network });

    for (const utxo of selection.selected) {
      psbt.addInput({
        hash: utxo.txid,
        index: utxo.vout,
        sequence: 0xfffffffd,
        witnessUtxo: {
          script: senderScript,
          value: BigInt(utxo.value),
        },
      });
    }

    psbt.addOutput({ address: recipient, value: amount });
    if (selection.change > 0n) {
      psbt.addOutput({ address: sender, value: selection.change });
    }

    psbtEl.value = psbt.toBase64();
    $('copy').disabled = false;
    void renderQr(psbtEl.value);
    summaryEl.innerHTML = `
      <strong>构造完成</strong><br>
      输入：${selection.selected.length} 个 UTXO，共 ${satsToBtc(selection.total)} BTC<br>
      收款：${satsToBtc(amount)} BTC<br>
      找零：${satsToBtc(selection.change)} BTC<br>
      矿工费：${selection.fee} sat（估算 ${feeRate} sat/vB）
    `;
    summaryEl.classList.remove('hidden');
    setStatus('未签名 PSBT 已生成。请在可信钱包中逐项核对后签名。');
  } catch (error) {
    setStatus(error.message, true);
  }
}

$('loadUtxos').addEventListener('click', loadUtxos);
$('build').addEventListener('click', buildPsbt);
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(psbtEl.value);
  setStatus('PSBT 已复制。');
});
