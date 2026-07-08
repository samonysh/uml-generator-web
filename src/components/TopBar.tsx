'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type Theme = 'light' | 'dark';

const NAV_COLLAPSED_KEY = 'uml_topbar_collapsed';

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}

export function TopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [theme, setTheme] = useState<Theme>('light');
  // 用户主动折叠 -> 收起为汉堡按钮；点击后弹出菜单
  const [collapsed, setCollapsed] = useState(false);
  // 折叠状态下菜单是否弹出
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setTheme(readInitialTheme());
    try {
      const saved = localStorage.getItem(NAV_COLLAPSED_KEY);
      if (saved === '1') {
        setCollapsed(true);
      } else if (saved === '0') {
        setCollapsed(false);
      } else if (typeof window !== 'undefined') {
        // 首次访问：窄屏默认折叠
        setCollapsed(window.matchMedia('(max-width: 720px)').matches);
      }
    } catch {}
  }, []);

  // 折叠状态下，点击外部或按 Esc 关闭菜单
  useEffect(() => {
    if (!collapsed || !menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapRef.current) return;
      if (!wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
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
  }, [collapsed, menuOpen]);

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

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(NAV_COLLAPSED_KEY, next ? '1' : '0');
      } catch {}
      if (!next) setMenuOpen(false);
      return next;
    });
    setMenuOpen(false);
  }, []);

  const showMenu = !collapsed || menuOpen;

  const actionsClass = collapsed
    ? 'topbar-actions collapsed'
    : 'topbar-actions';

  return (
    <div className="topbar">
      <div className="brand">📐 UML Generator</div>
      <div className="spacer" />
      <div className="topbar-menu-wrap" ref={wrapRef}>
        <button
          type="button"
          className="topbar-toggle"
          aria-label={
            collapsed
              ? menuOpen
                ? '收起菜单'
                : '展开菜单'
              : '折叠菜单'
          }
          aria-expanded={collapsed ? menuOpen : true}
          title={collapsed ? '展开 / 折叠菜单' : '折叠菜单到汉堡按钮'}
          onClick={() => {
            if (collapsed) {
              setMenuOpen((v) => !v);
            } else {
              toggleCollapsed();
            }
          }}
        >
          <span className="bar" aria-hidden />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        {showMenu && (
          <div className={actionsClass} role="menu">
            <Link
              href="/generator"
              className={`nav-link ${isActive('/generator')}`}
              onClick={closeMenu}
            >
              生成器
            </Link>
            <Link
              href="/settings"
              className={`nav-link ${isActive('/settings')}`}
              onClick={closeMenu}
            >
              模型设置
            </Link>
            <Link
              href="/about"
              className={`nav-link ${isActive('/about')}`}
              onClick={closeMenu}
            >
              About
            </Link>
            <button
              type="button"
              className="action-btn"
              onClick={openImportPicker}
            >
              导入项目
            </button>
            <button
              type="button"
              className="action-btn"
              onClick={startNewProject}
            >
              新建项目
            </button>
            <button
              type="button"
              className={`action-btn${collapsed ? '' : ' icon-only'}`}
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? '切换到明亮模式' : '切换到深色模式'
              }
              title={
                theme === 'dark' ? '切换到明亮模式' : '切换到深色模式'
              }
            >
              <span aria-hidden>{theme === 'dark' ? '☀' : '☾'}</span>
              {collapsed && (
                <span>{theme === 'dark' ? '明亮模式' : '深色模式'}</span>
              )}
            </button>
            {collapsed && (
              <button
                type="button"
                className="action-btn"
                onClick={toggleCollapsed}
                aria-label="退出折叠"
                title="展开为常驻工具栏"
              >
                展开为工具栏
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
