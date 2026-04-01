# 尾款支付页面

一个简洁的在线收尾款页面，用户选择商品款式、填写订单号后通过支付宝完成付款。

## 商品 SKU

| 款式 | 价格 |
|------|------|
| 金色-银芯 | ¥300 |
| 金色-铜芯 | ¥150 |
| 银色-银芯 | ¥300 |
| 银色-铜芯 | ¥150 |

## 功能

- 4 种 SKU 卡片式选择
- 备注栏（必填订单号）
- 点击提交后跳转支付宝收银台
- 支付完成自动回跳并显示成功状态
- 后端校验 SKU 和金额，防篡改

## 快速开始

```bash
npm install
npm start
```

浏览器访问 `http://localhost:8766`

## 部署到 Zeabur

1. 上传代码到 GitHub
2. Zeabur 选择「从 GitHub 部署」
3. 添加环境变量：

| 变量名 | 值 |
|--------|-----|
| `PUBLIC_URL` | `https://你的zeabur域名` |
| `ALIPAY_PRIVATE_KEY` | 支付宝应用私钥（整段 PEM 内容） |

## 技术栈

- 前端：纯 HTML + CSS（无框架，单文件）
- 后端：Node.js 原生 http 模块
- 支付：支付宝电脑网站支付（alipay-sdk）

## 项目结构

```
├── index.html      # 收尾款页面
├── server.mjs      # 后端服务器
├── package.json
├── Dockerfile      # 云端部署用
├── keys/           # 密钥文件（不提交到 Git）
└── .gitignore
```

## License

MIT
