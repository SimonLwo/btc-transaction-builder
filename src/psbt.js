import * as bitcoin from 'bitcoinjs-lib';
import { dustThreshold, selectUtxos } from './transaction.js';

export const network = bitcoin.networks.bitcoin;

export function assertNativeSegwit(address) {
  let decoded;
  try {
    decoded = bitcoin.address.fromBech32(address);
  } catch {
    throw new Error('发送地址格式不正确。请输入主网 bc1q P2WPKH 地址。');
  }
  if (decoded.prefix !== 'bc' || decoded.version !== 0 || decoded.data.length !== 20) {
    throw new Error('发送地址目前只支持主网 bc1q 原生隔离见证 P2WPKH 地址。');
  }
}

export function addressToScript(address) {
  try {
    return bitcoin.address.toOutputScript(address, network);
  } catch {
    throw new Error('收款地址格式不正确或不是 Bitcoin 主网地址。');
  }
}

export function planTransaction({ sender, recipient, amount, feeRate, utxos }) {
  assertNativeSegwit(sender);
  const senderScript = bitcoin.address.toOutputScript(sender, network);
  const recipientScript = addressToScript(recipient);
  const recipientDust = dustThreshold(recipientScript);
  if (amount < recipientDust) {
    throw new Error(`发送金额过小；该类地址至少需要 ${recipientDust} sat，才能避免尘埃输出。`);
  }

  return selectUtxos(utxos, amount, feeRate, recipientScript, senderScript);
}

export function buildUnsignedPsbt({ sender, recipient, amount, feeRate, utxos }) {
  const senderScript = bitcoin.address.toOutputScript(sender, network);
  const selection = planTransaction({ sender, recipient, amount, feeRate, utxos });
  const psbt = new bitcoin.Psbt({ network });
  for (const utxo of selection.selected) {
    psbt.addInput({
      hash: utxo.txid,
      index: utxo.vout,
      sequence: 0xfffffffd,
      witnessUtxo: { script: senderScript, value: BigInt(utxo.value) },
    });
  }
  psbt.addOutput({ address: recipient, value: amount });
  if (selection.change > 0n) psbt.addOutput({ address: sender, value: selection.change });

  return { base64: psbt.toBase64(), selection };
}
