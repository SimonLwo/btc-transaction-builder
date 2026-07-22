const P2WPKH_INPUT_BASE_BYTES = 41;
const P2WPKH_INPUT_WITNESS_BYTES = 109;
const SEGWIT_MARKER_AND_FLAG_WEIGHT = 2;

function varIntBytes(value) {
  if (value < 0xfd) return 1;
  if (value <= 0xffff) return 3;
  if (value <= 0xffffffff) return 5;
  return 9;
}

export function outputVbytes(script) {
  return 8 + varIntBytes(script.length) + script.length;
}

export function estimateP2wpkhTransactionVbytes(inputCount, outputScripts) {
  const baseBytes =
    4 +
    varIntBytes(inputCount) +
    inputCount * P2WPKH_INPUT_BASE_BYTES +
    varIntBytes(outputScripts.length) +
    outputScripts.reduce((total, script) => total + outputVbytes(script), 0) +
    4;
  const weight =
    baseBytes * 4 +
    SEGWIT_MARKER_AND_FLAG_WEIGHT +
    inputCount * P2WPKH_INPUT_WITNESS_BYTES;

  return Math.ceil(weight / 4);
}

function isP2wpkh(script) {
  return script.length === 22 && script[0] === 0x00 && script[1] === 0x14;
}

function isP2wsh(script) {
  return script.length === 34 && script[0] === 0x00 && script[1] === 0x20;
}

function isP2tr(script) {
  return script.length === 34 && script[0] === 0x51 && script[1] === 0x20;
}

export function dustThreshold(script, dustRelayFee = 3) {
  // Bitcoin Core 的常用 dust 计算：创建该输出的大小，加上未来花费它的估算大小。
  const spendVbytes = isP2wpkh(script) || isP2wsh(script) || isP2tr(script) ? 67 : 148;
  return BigInt((outputVbytes(script) + spendVbytes) * dustRelayFee);
}

export function selectUtxos(utxos, target, feeRate, recipientScript, changeScript) {
  const sorted = [...utxos].sort((a, b) => b.value - a.value);
  const selected = [];
  let total = 0n;

  for (const utxo of sorted) {
    selected.push(utxo);
    total += BigInt(utxo.value);

    const withChangeVbytes = estimateP2wpkhTransactionVbytes(selected.length, [
      recipientScript,
      changeScript,
    ]);
    const feeWithChange = BigInt(Math.ceil(withChangeVbytes * feeRate));
    if (total >= target + feeWithChange) {
      const change = total - target - feeWithChange;
      if (change >= dustThreshold(changeScript)) {
        return { selected, total, fee: feeWithChange, change, vbytes: withChangeVbytes };
      }
    }

    const withoutChangeVbytes = estimateP2wpkhTransactionVbytes(selected.length, [recipientScript]);
    const minimumFeeWithoutChange = BigInt(Math.ceil(withoutChangeVbytes * feeRate));
    if (total >= target + minimumFeeWithoutChange) {
      return {
        selected,
        total,
        fee: total - target,
        change: 0n,
        vbytes: withoutChangeVbytes,
      };
    }
  }

  throw new Error('余额不足以覆盖发送金额和矿工费。');
}
