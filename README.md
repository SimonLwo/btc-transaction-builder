# BTC Transaction Builder

这是一个教学与原型用途的浏览器应用：

- Bitcoin 主网
- 发送地址仅支持 `bc1q...` P2WPKH
- 在线通过 mempool.space 查询已确认 UTXO 与建议费率
- 单一收款地址
- 自动选择 UTXO
- 找零自动回发送地址
- 生成 Base64 格式的未签名 PSBT
- 不读取私钥、不签名、不广播

## 运行

先安装 Node.js LTS，然后在 VS Code 中打开本文件夹，打开终端并执行：

```bash
npm install
npm run dev
```

终端会显示类似：

```text
Local: http://localhost:5173/
```

按住 Ctrl 点击该地址，或复制到浏览器打开。

## 使用顺序

1. 输入自己的主网 `bc1q...` 地址。
2. 点击“查询 UTXO 与费率”。
3. 输入收款地址和 BTC 金额。
4. 点击“构造未签名 PSBT”。
5. 将 Base64 PSBT 导入可信钱包签名。
6. 在钱包里核对输入、收款地址、金额、找零和矿工费。

## 明确限制

- 没有经过安全审计，不应直接用于大额资金。
- 只处理已确认 UTXO。
- 发送地址暂不支持 Taproot、P2SH、Legacy。
- 输入按 P2WPKH 的保守签名大小估算，输出按实际脚本长度计算；签名后的真实大小仍可能略有差异。
- 会阻止低于常用节点转发策略 dust 阈值的收款或找零输出。
- UTXO 选择只是“从大到小凑够”，不是隐私或费用最优算法。
- 查询阶段依赖 mempool.space，因此不是完全离线应用；PSBT 构造本身在浏览器本地完成。

## 开发检查

```bash
npm run check
npm run build
```

项目要求 Node.js 20.19 或更高版本。依赖目录 `node_modules/` 不应提交到 Git。
