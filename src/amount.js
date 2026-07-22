export function btcToSats(value) {
  const normalized = String(value).trim();
  if (!/^\d+(\.\d{1,8})?$/.test(normalized)) {
    throw new Error('BTC 金额格式错误，最多 8 位小数。');
  }

  const [whole, fraction = ''] = normalized.split('.');
  return BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0'));
}

export function satsToBtc(sats) {
  const value = BigInt(sats);
  const whole = value / 100_000_000n;
  const fraction = (value % 100_000_000n).toString().padStart(8, '0');
  return `${whole}.${fraction}`;
}
