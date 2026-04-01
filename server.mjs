import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AlipaySdk } from 'alipay-sdk';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8766;

// ============================================================
//  支付宝配置（支持环境变量，方便云端部署）
// ============================================================
function getPrivateKey() {
  if (process.env.ALIPAY_PRIVATE_KEY) return process.env.ALIPAY_PRIVATE_KEY;
  try { return fs.readFileSync(path.join(__dirname, 'keys/prod_private_key.pem'), 'utf-8'); }
  catch { return ''; }
}

const ALIPAY_CONFIG = {
  appId: process.env.ALIPAY_APP_ID || '2021006144642113',
  privateKey: getPrivateKey(),
  alipayPublicKey: process.env.ALIPAY_PUBLIC_KEY || 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAre9+i/ee/1npy7GlbeiLXPiLPHsTb1VUzr/AMwXKeP90BzepVJZimvEJj5ouFsu6PJ6pgLQaby1DQES0TlpZF19Xi1Tsn41BkuYGwyVYJgCNCKoF0COfwdI/G2gzw/Qc+EFn5HvbK3ecotP5nJRXhf+NQMrdbuJJpLXi+e4e4g67fS/M/u2ssBKfHRvDKPinu0XL9xi7waBQRsiMs8a1PgJiVXWP/4lPK7FwLzHZTzv+Rq4SAs+lu4Zv5TY7sVTrp4WqeVEeRR9qXz8chLq3i9k8tFJp+ADv3jcMubtmZp8gojXLdvjGJ5xohDSmYjd7pY6hZW0XtcayRTSjTxseBQIDAQAB',
  gateway: 'https://openapi.alipay.com/gateway.do',
  signType: 'RSA2',
};

let PUBLIC_BASE_URL = process.env.PUBLIC_URL || `http://localhost:${PORT}`;

let alipaySdk = null;
if (ALIPAY_CONFIG.privateKey) {
  try {
    alipaySdk = new AlipaySdk(ALIPAY_CONFIG);
    console.log('✅ 支付宝 SDK 已初始化');
  } catch (e) {
    console.error('⚠️ 支付宝 SDK 初始化失败:', e.message);
  }
} else {
  console.log('⚠️ 未配置支付宝私钥，支付功能暂不可用');
}

// 内存订单存储
const orders = new Map();

// SKU 定义（后端校验）
const SKU_MAP = {
  'gold-silver':  { name: '金色-银芯', price: '300.00' },
  'gold-copper':  { name: '金色-铜芯', price: '150.00' },
  'silver-silver':{ name: '银色-银芯', price: '300.00' },
  'silver-copper':{ name: '银色-铜芯', price: '150.00' },
};

// ============================================================
//  静态文件
// ============================================================
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.ico':  'image/x-icon',
};

function serveStatic(req, res) {
  const urlPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(__dirname, urlPath);
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ============================================================
//  工具函数
// ============================================================
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  });
}

function jsonRes(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(data));
}

// ============================================================
//  支付宝接口
// ============================================================

// POST /api/pay/create { sku, price, remark }
async function handleCreatePay(req, res) {
  if (!alipaySdk) {
    return jsonRes(res, 503, { error: '支付功能暂不可用，请联系客服' });
  }

  const body = JSON.parse(await readBody(req));
  const { sku, remark } = body;

  // 校验 SKU
  const skuInfo = SKU_MAP[sku];
  if (!skuInfo) return jsonRes(res, 400, { error: '无效的商品款式' });
  if (!remark || !remark.trim()) return jsonRes(res, 400, { error: '请填写订单号备注' });

  const outTradeNo = 'TP_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex');

  try {
    const formHtml = await alipaySdk.pageExec('alipay.trade.page.pay', {
      notify_url: `${PUBLIC_BASE_URL}/api/pay/notify`,
      return_url: `${PUBLIC_BASE_URL}/api/pay/return`,
      bizContent: {
        out_trade_no: outTradeNo,
        total_amount: skuInfo.price,
        subject: `尾款 - ${skuInfo.name}`,
        body: `备注: ${remark.trim()}`,
        product_code: 'FAST_INSTANT_TRADE_PAY',
      },
    });

    orders.set(outTradeNo, {
      status: 'pending',
      sku,
      skuName: skuInfo.name,
      price: skuInfo.price,
      remark: remark.trim(),
      createdAt: Date.now(),
      formHtml,
    });
    console.log(`[Pay] 订单创建: ${outTradeNo} | ${skuInfo.name} ¥${skuInfo.price} | 备注: ${remark.trim()}`);

    jsonRes(res, 200, {
      ok: true,
      outTradeNo,
      payUrl: `/api/pay/go?order=${encodeURIComponent(outTradeNo)}`,
    });
  } catch (e) {
    console.error('[Pay] 创建失败:', e);
    jsonRes(res, 500, { error: e.message || '创建订单失败' });
  }
}

// GET /api/pay/go?order=xxx — 中间跳转页
function handlePayGo(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const outTradeNo = url.searchParams.get('order') || '';
  const order = orders.get(outTradeNo);

  if (!order || !order.formHtml) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h1>订单不存在或已过期</h1><p><a href="/">返回</a></p>');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>正在跳转到支付宝...</title>
<style>body{display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;background:#f5f0e8;color:#333;}
.loading{text-align:center;}.spinner{width:40px;height:40px;border:4px solid #ddd;border-top-color:#1677ff;border-radius:50%;animation:spin .8s linear infinite;margin:0 auto 16px;}
@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div class="loading"><div class="spinner"></div><p>正在跳转到支付宝收银台，请稍候…</p></div>
${order.formHtml}</body></html>`);
}

// GET /api/pay/return — 支付完成同步回跳
function handlePayReturn(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const outTradeNo = url.searchParams.get('out_trade_no') || '';
  if (orders.has(outTradeNo)) {
    orders.get(outTradeNo).status = 'paid';
  }
  console.log(`[Pay] 同步回跳: ${outTradeNo}`);
  res.writeHead(302, { Location: `/?paid=1&order=${encodeURIComponent(outTradeNo)}` });
  res.end();
}

// POST /api/pay/notify — 支付宝异步通知
async function handlePayNotify(req, res) {
  const body = await readBody(req);
  const params = Object.fromEntries(new URLSearchParams(body));
  console.log(`[Pay] 异步通知: trade_no=${params.trade_no}, status=${params.trade_status}`);
  const outTradeNo = params.out_trade_no;
  if (outTradeNo && orders.has(outTradeNo)) {
    if (params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'TRADE_FINISHED') {
      orders.get(outTradeNo).status = 'paid';
    }
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('success');
}

// GET /api/pay/status?order=xxx
function handlePayStatus(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const outTradeNo = url.searchParams.get('order') || '';
  const order = orders.get(outTradeNo);
  jsonRes(res, 200, {
    ok: true,
    outTradeNo,
    status: order ? order.status : 'not_found',
  });
}

// ============================================================
//  路由
// ============================================================
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
      'access-control-max-age': '86400',
    });
    res.end();
    return;
  }

  const urlPath = req.url.split('?')[0];

  if (req.method === 'POST' && urlPath === '/api/pay/create')  return handleCreatePay(req, res);
  if (req.method === 'GET'  && urlPath === '/api/pay/go')      return handlePayGo(req, res);
  if (req.method === 'GET'  && urlPath === '/api/pay/return')  return handlePayReturn(req, res);
  if (req.method === 'POST' && urlPath === '/api/pay/notify')  return handlePayNotify(req, res);
  if (req.method === 'GET'  && urlPath === '/api/pay/status')  return handlePayStatus(req, res);

  serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`🚀 尾款支付服务已启动: http://localhost:${PORT}/`);
  console.log(`   PUBLIC_URL: ${PUBLIC_BASE_URL}`);
});
