const API = 'https://mempool.space/api';
const REQUEST_TIMEOUT_MS = 10_000;

async function fetchJson(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`mempool.space 返回 HTTP ${response.status}。`);
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('mempool.space 请求超时，请稍后重试。');
    if (error instanceof SyntaxError) throw new Error('mempool.space 返回了无法解析的数据。');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function isValidUtxo(utxo) {
  return (
    utxo &&
    /^[0-9a-f]{64}$/i.test(utxo.txid) &&
    Number.isInteger(utxo.vout) &&
    utxo.vout >= 0 &&
    utxo.vout <= 0xffffffff &&
    Number.isSafeInteger(utxo.value) &&
    utxo.value > 0 &&
    typeof utxo.status?.confirmed === 'boolean' &&
    (utxo.status.block_height === undefined ||
      (Number.isSafeInteger(utxo.status.block_height) && utxo.status.block_height > 0)) &&
    (utxo.status.block_time === undefined ||
      (Number.isSafeInteger(utxo.status.block_time) &&
        utxo.status.block_time > 0 &&
        utxo.status.block_time <= 10_000_000_000))
  );
}

export async function getConfirmedUtxos(address) {
  const data = await fetchJson(`/address/${encodeURIComponent(address)}/utxo`);
  if (!Array.isArray(data) || data.some((utxo) => !isValidUtxo(utxo))) {
    throw new Error('mempool.space 返回的 UTXO 数据格式不正确。');
  }

  const seen = new Set();
  return data.filter((utxo) => {
    const outpoint = `${utxo.txid}:${utxo.vout}`;
    if (seen.has(outpoint)) throw new Error('mempool.space 返回了重复的 UTXO。');
    seen.add(outpoint);
    return utxo.status.confirmed;
  });
}

export async function getRecommendedFees() {
  const data = await fetchJson('/v1/fees/recommended');
  const fields = ['fastestFee', 'halfHourFee', 'hourFee', 'economyFee', 'minimumFee'];
  if (
    !data ||
    fields.some((field) => !Number.isFinite(data[field]) || data[field] < 1 || data[field] > 10_000)
  ) {
    throw new Error('mempool.space 返回的建议费率格式不正确。');
  }
  return Object.fromEntries(fields.map((field) => [field, Math.ceil(data[field])]));
}
