'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type Theme = 'light' | 'dark';

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}

export function TopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const [theme, setTheme] = useState<Theme>('light');
  // 最右侧菜单是否展开
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setTheme(readInitialTheme());
  }, []);

  // 点击外部或按 Esc 关闭菜单
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!menuWrapRef.current) return;
      if (!menuWrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const isActive = useCallback(
    (p: string) => (pathname === p ? 'active' : ''),
    [pathname],
  );

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const startNewProject = useCallback(() => {
    const stamp = Date.now().toString(36);
    router.push(`/generator?new=${stamp}`);
    closeMenu();
  }, [router, closeMenu]);

  const openImportPicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        JSON.parse(text);
        sessionStorage.setItem('__import_project__', text);
        const stamp = Date.now().toString(36);
        router.push(`/generator?import=${stamp}`);
        closeMenu();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        alert(`导入失败：无法解析所选文件（${msg}）`);
      }
    },
    [router, closeMenu],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      try {
        document.documentElement.setAttribute('data-theme', next);
        document.documentElement.style.colorScheme = next;
        localStorage.setItem('uml_theme', next);
      } catch {}
      return next;
    });
  }, []);

  return (
    <div className="topbar">
      <div className="brand">📐 UML Generator</div>

      {/* logo 右侧：页面导航链接 */}
      <nav className="topbar-nav" aria-label="主导航">
        <Link
          href="/generator"
          className={`nav-link ${isActive('/generator')}`}
        >
          生成器
        </Link>
        <Link
          href="/settings"
          className={`nav-link ${isActive('/settings')}`}
        >
          模型设置
        </Link>
        <Link href="/about" className={`nav-link ${isActive('/about')}`}>
          About
        </Link>
      </nav>

      <div className="spacer" />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {/* 最右侧：功能菜单按钮，点击展开/折叠功能项 */}
      <div className="topbar-menu-wrap" ref={menuWrapRef}>
        <button
          type="button"
          className="topbar-toggle"
          aria-label={menuOpen ? '收起菜单' : '展开菜单'}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          title="功能菜单"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span className="bar" aria-hidden />
        </button>

        {menuOpen && (
          <div className="topbar-menu" role="menu">
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={startNewProject}
            >
              <span className="menu-item-icon" aria-hidden>＋</span>
              <span className="menu-item-label">新建项目</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={openImportPicker}
            >
              <span className="menu-item-icon" aria-hidden>↥</span>
              <span className="menu-item-label">导入项目</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? '切换到明亮模式' : '切换到深色模式'
              }
            >
              <span className="menu-item-icon" aria-hidden>
                {theme === 'dark' ? '☀' : '☾'}
              </span>
              <span className="menu-item-label">
                {theme === 'dark' ? '明亮模式' : '深色模式'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
