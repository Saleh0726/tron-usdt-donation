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
    await new Promise(resolve => setTimeout(resolve, 200));

    const decimalsHex = await callConstant(address, 'decimals()');
    await new Promise(resolve => setTimeout(resolve, 200));

    const parameter = addressHex.slice(2).toLowerCase().padStart(64, '0');
    const balanceHex = await callConstant(address, 'balanceOf(address)', parameter);

    const cleanSymbol = symbolHex.replace(/(00)+$/, '');
    const symbol = Buffer.from(cleanSymbol, 'hex').toString('utf8');
    const decimals = Number(BigInt('0x' + decimalsHex));
    const balance = BigInt('0x' + balanceHex).toString();

    return res.status(200).json({ symbol, decimals, balance });
  } catch (error) {
    const status = error.status === 429 ? 429 : 502;
    return res.status(status).json({ error: error.message || 'فشل الاتصال بـ TronGrid' });
  }
};
