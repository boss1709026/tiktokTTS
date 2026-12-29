import { HttpsProxyAgent } from 'https-proxy-agent';

const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;

/** Agent dùng khi máy phải đi qua proxy; undefined nếu không có proxy. */
export const proxyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl) : undefined;
