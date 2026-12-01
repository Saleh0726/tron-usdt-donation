// Vercel serverless endpoint: keeps the TronGrid API key on the server.
const TOKEN = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TRONGRID_URL = 'https://api.trongrid.io/wallet/triggerconstantcontract';

async function callConstant(address, selector, parameter = '') {
  const response = await fetch(TRONGRID_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'TRON-PRO-API-KEY': process.env.TRONGRID_API_KEY || ''
    },
    body: JSON.stringify({
      owner_address: address,
      contract_address: TOKEN,
      function_selector: selector,
      parameter,
      visible: true
    })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(data.Error || data.error || `TronGrid HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  if (data?.result?.result !== true || !data.constant_result?.[0]) {
    throw new Error(data?.result?.message || data?.message || 'تعذر قراءة بيانات عقد USDT');
  }

  return data.constant_result[0];
}

// TRC20 string return values are ABI-encoded as offset + length + UTF-8 bytes.
// Some contracts instead return a fixed bytes32 value, so support that too.
function decodeAbiString(hex) {
  if (typeof hex !== 'string' || !/^(?:[0-9a-fA-F]{2})+$/.test(hex)) {
    throw new Error('استجابة رمز العملة من العقد ليست بصيغة hex صحيحة');
  }

  const value = hex.toLowerCase();

  if (value.length >= 128) {
    const offset = Number(BigInt('0x' + value.slice(0, 64))) * 2;

    if (
      Number.isSafeInteger(offset) &&
      offset >= 64 &&
      offset + 64 <= value.length
    ) {
      const byteLength = Number(BigInt('0x' + value.slice(offset, offset + 64)));
      const start = offset + 64;
      const end = start + byteLength * 2;

      if (
        Number.isSafeInteger(byteLength) &&
        byteLength >= 0 &&
        end <= value.length
      ) {
        return Buffer.from(value.slice(start, end), 'hex').toString('utf8');
      }
    }
  }

  // Fallback for bytes32-style symbol responses.
  const fixed = value.replace(/(00)+$/, '');
  return Buffer.from(fixed, 'hex').toString('utf8');
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.TRONGRID_API_KEY) {
    return res.status(500).json({ error: 'لم يتم إعداد TRONGRID_API_KEY في إعدادات الخادم' });
  }

  const { address, addressHex } = req.body || {};

  if (
    typeof address !== 'string' ||
    !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address) ||
    typeof addressHex !== 'string' ||
    !/^41[0-9a-fA-F]{40}$/.test(addressHex)
  ) {
    return res.status(400).json({ error: 'عنوان TRON غير صالح' });
  }

  try {
    const symbolHex = await callConstant(address, 'symbol()');
    const symbol = decodeAbiString(symbolHex);

    await new Promise(resolve => setTimeout(resolve, 200));

    const decimalsHex = await callConstant(address, 'decimals()');
    await new Promise(resolve => setTimeout(resolve, 200));

    const parameter = addressHex.slice(2).toLowerCase().padStart(64, '0');
    const balanceHex = await callConstant(address, 'balanceOf(address)', parameter);

    const decimals = Number(BigInt('0x' + decimalsHex));
    const balance = BigInt('0x' + balanceHex).toString();

    return res.status(200).json({ symbol, decimals, balance });
  } catch (error) {
    const status = error.status === 429 ? 429 : 502;
    return res.status(status).json({ error: error.message || 'فشل الاتصال بـ TronGrid' });
  }
};
