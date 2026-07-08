'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useRef } from 'react';

export function TopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isActive = useCallback(
    (p: string) => (pathname === p ? 'active' : ''),
    [pathname],
  );

  const startNewProject = useCallback(() => {
    // 触发生成器页面通过 key 变化重新挂载并清空所有客户端状态
    const stamp = Date.now().toString(36);
    router.push(`/generator?new=${stamp}`);
  }, [router]);

  const openImportPicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // 允许再次选择同一文件时依然触发 change
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        // 校验一下是不是合法 JSON，避免把无效内容塞进 sessionStorage
        JSON.parse(text);
        sessionStorage.setItem('__import_project__', text);
        const stamp = Date.now().toString(36);
        router.push(`/generator?import=${stamp}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        alert(`导入失败：无法解析所选文件（${msg}）`);
      }
    },
    [router],
  );

  return (
    <div className="topbar">
      <div className="brand">📐 UML Generator</div>
      <nav className="nav">
        <Link href="/generator" className={isActive('/generator')}>
          生成器
        </Link>
        <Link href="/settings" className={isActive('/settings')}>
          模型设置
        </Link>
        <Link href="/about" className={isActive('/about')}>
          About
        </Link>
      </nav>
      <div className="spacer" />
      <div className="actions">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <button onClick={openImportPicker} style={{ marginRight: 8 }}>
          导入项目
        </button>
        <button onClick={startNewProject}>新建项目</button>
      </div>
    </div>
  );
}
