import { NextResponse } from 'next/server';
import { KROKI_BASE } from '@/lib/kroki';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/health
 *
 * 简易健康检查端点，供负载均衡 / 监控探针使用。返回当前服务的基本信息与
 * Kroki 端点配置，方便调用方定位问题。
 */
export function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'uml-generator-web',
    apiVersion: 'v1',
    krokiBase: KROKI_BASE,
    timestamp: new Date().toISOString(),
  });
}
